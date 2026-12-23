"""Render CloudFormation with the shared customer authenticator in the inline package."""
from pathlib import Path
import hashlib
import json
import re
import sys

ROOT = Path(__file__).resolve().parent
SHARED = ROOT.parents[1] / 'amplify/functions/shared/lambda_utils'
API = 'zllr9lrg7j'
ACCOUNT = '775261844268'
PATH = '/dastavez/legal/ai'
MODEL = 'anthropic.claude-sonnet-4-6'


def code():
    auth = (SHARED/'customer_auth.py').read_text().split('def authorize_resource(')[0]
    client = re.search(r'^CUSTOMER_APP_CLIENT_ID = "([a-z0-9]+)"',
                       (SHARED/'customer_session_config.py').read_text(), re.M)[0]
    auth = auth.replace('from lambda_utils.customer_session_config import CUSTOMER_APP_CLIENT_ID', client)
    handler = re.sub('^from lambda_utils.(?:customer_auth|ecommerce.reference_ids) import .*$', '',
                     (ROOT/'handler.py').read_text(), flags=re.M)
    refs = (SHARED/'ecommerce/reference_ids.py').read_text()
    source = auth+'\n'+refs+'\n'+handler
    compile(source, 'index.py', 'exec')
    return source


def arn(name):
    return {'Fn::GetAtt':[name,'Arn']}


def template(live_alias=False):
    resources = {}

    def add(name, kind, **props):
        resources[name] = {'Type':'AWS::'+kind,'Properties':props}

    add('Usage','DynamoDB::Table', BillingMode='PAY_PER_REQUEST',
        KeySchema=[dict(AttributeName='pk',KeyType='HASH')],
        AttributeDefinitions=[dict(AttributeName='pk',AttributeType='S')],
        TimeToLiveSpecification=dict(AttributeName='expires',Enabled=True))
    resources['Usage'].update(DeletionPolicy='Retain', UpdateReplacePolicy='Retain')
    models = [f'arn:aws:bedrock:us-east-1:{ACCOUNT}:inference-profile/us.{MODEL}'] + [
        f'arn:aws:bedrock:{region}::foundation-model/{MODEL}'
        for region in ('us-east-1','us-east-2','us-west-2')]
    trust = dict(Effect='Allow',Principal={'Service':'lambda.amazonaws.com'}, Action='sts:AssumeRole')
    grants = [
        dict(Effect='Allow', Action=['dynamodb:'+op for op in ('ConditionCheckItem','PutItem','UpdateItem')],
             Resource=arn('Usage')),
        dict(Effect='Allow', Action='bedrock:InvokeModel', Resource=models)]
    # CloudWatch Logs (CreateLogGroup/Stream, PutLogEvents). It was attached by hand in AWS after the
    # function logged nothing; declaring it here keeps a redeploy from removing it.
    add('Role','IAM::Role', AssumeRolePolicyDocument=dict(Version='2012-10-17',Statement=[trust]),
        ManagedPolicyArns=['arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole'],
        Policies=[dict(PolicyName='DraftPilot',PolicyDocument=dict(Version='2012-10-17',Statement=grants))])
    add('Draft','Lambda::Function', Runtime='python3.15',Handler='index.handler',MemorySize=512,
        Timeout=28, Role=arn('Role'),Code={'ZipFile':code()},
        Environment={'Variables':{'USAGE_TABLE':{'Ref':'Usage'}}})
    target = arn('Draft')
    if live_alias:
        # Opt-in (`stack.py --live-alias`): route through an immutable version behind a `live` alias, so an
        # edit to $LATEST is no longer instantly live. The version's logical id embeds the code hash, so a
        # code change publishes a new version and moves the alias in the same stack update.
        digest = hashlib.sha256(code().encode()).hexdigest()[:12]
        add('Version'+digest,'Lambda::Version', FunctionName={'Ref':'Draft'},
            Description='dastavez pilot '+digest)
        add('Live','Lambda::Alias', FunctionName={'Ref':'Draft'}, Name='live',
            FunctionVersion={'Fn::GetAtt':['Version'+digest,'Version']})
        target = {'Ref':'Live'}
    add('Integration','ApiGatewayV2::Integration',ApiId=API,IntegrationType='AWS_PROXY',
        IntegrationUri=target,PayloadFormatVersion='2.0',TimeoutInMillis=29500)
    add('Invoke','Lambda::Permission',Action='lambda:InvokeFunction',FunctionName=target,
        Principal='apigateway.amazonaws.com',SourceAccount=ACCOUNT,
        SourceArn=f'arn:aws:execute-api:us-east-1:{ACCOUNT}:{API}/prod/POST{PATH}')
    add('Route','ApiGatewayV2::Route',ApiId=API,RouteKey='POST '+PATH,
        Target={'Fn::Join':['',['integrations/',{'Ref':'Integration'}]]})
    resources['Route']['DependsOn']='Invoke'
    if live_alias:
        resources['Integration']['DependsOn']='Invoke'
    return {'AWSTemplateFormatVersion':'2010-09-09','Resources':resources}


if __name__=='__main__':
    print(json.dumps(template('--live-alias' in sys.argv)))
