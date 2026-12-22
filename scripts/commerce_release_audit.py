#!/usr/bin/env python3
"""Read-only commerce release acceptance. Never print environment values or credentials."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import boto3

FUNCTIONS = (
    'wecare-checkout', 'wecare-invoice-engine', 'wecare-outbound-whatsapp',
    'wecare-whatsapp-business-api', 'wecare-razorpay-webhook',
    'wecare-whatsapp-template-management',
)
EXPECTATIONS = ('EXPECTED_CONFIGURATION_NAME', 'EXPECTED_PROVIDER_MID')


def _provider_read(lam, path, waba):
    response = lam.invoke(FunctionName='wecare-whatsapp-business-api:live',
        InvocationType='RequestResponse', Payload=json.dumps({
            'httpMethod': 'GET', 'path': path, 'queryStringParameters': {'wabaId': waba}}).encode())
    stream = response['Payload']
    try:
        payload = json.loads(stream.read())
    finally:
        stream.close()
    if response.get('FunctionError') or payload.get('statusCode') != 200:
        raise ValueError('Provider read unavailable')
    return json.loads(payload['body'])


def audit_release(lam, hosting, manifest, expected_commit, *, app_name='wecare-digital', env_name='production'):
    """Compare published versions and the commit Amplify Gen 3 production serves; provider approval remains an external read."""
    expected_hashes = {row['name']: row['sha'] for row in manifest}
    configs = {name: lam.get_function_configuration(FunctionName=name, Qualifier='live')
               for name in FUNCTIONS}
    checkout = configs['wecare-checkout'].get('Environment', {}).get('Variables', {})
    rows = []
    for name, config in configs.items():
        env = config.get('Environment', {}).get('Variables', {})
        row = {'name': name, 'version': config['Version'], 'sha': config['CodeSha256'],
               'package_matches': config['CodeSha256'] == expected_hashes.get(name),
               'active': config.get('State') == 'Active'}
        if name in ('wecare-invoice-engine', 'wecare-outbound-whatsapp'):
            row['payment_expectations_match'] = all(
                checkout.get(key) and env.get(key) == checkout[key] for key in EXPECTATIONS)
        rows.append(row)
    outbound = configs['wecare-outbound-whatsapp'].get('Environment', {}).get('Variables', {})
    invoice = configs['wecare-invoice-engine'].get('Environment', {}).get('Variables', {})
    smoke_mode = outbound.get('WA_LIVE_SMOKE_TEST', '').strip().lower() == 'true'
    provider = {'payment_template_approved': False, 'payment_configuration_matches': False,
                'invoice_template_approved': False, 'order_status_template_approved': False}
    try:
        waba = checkout.get('WABA_ID') or '2094615664435155'
        templates = _provider_read(lam, '/wa-business/payment-templates/list', waba).get('data', [])
        name = invoice.get('WA_PAY_TEMPLATE', 'wecare_whatapp_native_pay_template')
        provider['payment_template_approved'] = any(
            row.get('name') == name and row.get('status') == 'APPROVED'
            and row.get('language') == 'en' and row.get('category') == 'UTILITY'
            and row.get('sub_category') == 'ORDER_DETAILS' for row in templates)
        invoice_name = (invoice.get('WA_INVOICE_TEMPLATE')
                        or 'wecare_default_invoice_image_template')
        provider['invoice_template_approved'] = any(
            row.get('name') == invoice_name and row.get('status') == 'APPROVED'
            and row.get('category') == 'UTILITY'
            and row.get('language') == 'en'
            for row in templates)
        # GATING: the payment rail is template-only after capture. If this template is not
        # APPROVED/UTILITY/ORDER_STATUS/en, payment confirmation cannot complete consistently and
        # the release must not advertise ordinary payment collection as ready.
        order_status_name = (outbound.get('WA_ORDER_STATUS_TEMPLATE')
                             or 'wecare_order_status_v3')
        provider['order_status_template_approved'] = any(
            row.get('name') == order_status_name and row.get('status') == 'APPROVED'
            and row.get('category') == 'UTILITY' and row.get('sub_category') == 'ORDER_STATUS'
            and row.get('language') == 'en'
            for row in templates)
        configurations = _provider_read(lam, '/wa-business/payment-config/list', waba).get('data', [])
        provider['payment_configuration_matches'] = any(
            row.get('configuration_name') == checkout.get('EXPECTED_CONFIGURATION_NAME')
            and str(row.get('status', '')).lower() == 'active'
            and str(row.get('provider_name', '')).lower() == 'razorpay'
            and row.get('provider_mid') == checkout.get('EXPECTED_PROVIDER_MID')
            for row in configurations)
    except Exception as error:
        provider['read_error_type'] = type(error).__name__
    app = {'AppName': app_name, 'EnvironmentName': env_name}
    routes = hosting.get_alias(**app, AliasName='production')['RoutingConfig']
    # Gen 3 serves exactly what the production alias routes to; a split or empty route is never "released".
    fully_routed = len(routes) == 1 and routes[0]['Weight'] == 100
    deployment = (hosting.get_deployment(**app, DeploymentId=routes[0]['DeploymentId']) if fully_routed
                  else {'DeploymentId': None, 'Status': 'NOT_FULLY_ROUTED', 'SourceConfig': {}})
    commit = deployment.get('SourceConfig', {}).get('GitSource', {}).get('CommitId')
    website = {'deployment_id': deployment['DeploymentId'], 'status': deployment['Status'], 'commit': commit,
               'matches_expected_commit': deployment['Status'] == 'SUCCEEDED' and commit == expected_commit}
    ready = (all(row['package_matches'] and row['active']
                 and row.get('payment_expectations_match', True) for row in rows)
             and not smoke_mode
             and provider['payment_template_approved']
             and provider['order_status_template_approved']
             and provider['invoice_template_approved']
             and provider['payment_configuration_matches'])
    return {'functions': rows, 'qa_only': smoke_mode, 'provider': provider, 'website': website,
            'ordinary_payment_collection_ready': ready,
            'release_complete': ready and website['matches_expected_commit']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--expected-commit', required=True)
    parser.add_argument('--app-name', default='wecare-digital', help='Amplify Gen 3 app')
    args = parser.parse_args()
    result = audit_release(boto3.client('lambda', region_name='us-east-1'),
                           boto3.client('amplifygen3', region_name='us-east-1'),
                           json.loads(args.manifest.read_text()), args.expected_commit,
                           app_name=args.app_name)
    print(json.dumps(result, indent=2))
    return 0 if result['release_complete'] else 1


if __name__ == '__main__':
    sys.exit(main())
