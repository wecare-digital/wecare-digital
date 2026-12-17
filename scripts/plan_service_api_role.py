"""Offline role proposal for review. No role creation, policy attachment or cutover."""
import json
from plan_f003_signer_trust import NEW, PREFIX, SIGNER

REGIONAL = 'us-east-1:775261844268:'
FN = 'wecare-service-api'
SOURCE = 'arn:aws:lambda:' + REGIONAL + 'function:' + FN
TABLE = 'arn:aws:dynamodb:' + REGIONAL + 'table/stack-wecare-digital-'
MEDIA = 'arn:aws:s3:::wecare-digital-get/secure/d/public/'
POLICY = PREFIX + 'policy/F003ServiceApiAssumeDownloadSigner'


def proposal():
    statements = []

    def allow(sid, actions, resources):
        statements.append(dict(Sid=sid, Effect='Allow', Action=actions, Resource=resources))

    def db(sid, operations, resources):
        allow(sid, ['dynamodb:' + op for op in operations.split()],
              [TABLE + name for name in resources.split()])

    db('OrderAndDocumentRecords', 'GetItem Scan PutItem UpdateItem', 'OrderTable DocumentTable')
    db('ReadIdentityAndPaymentState', 'GetItem', 'ContactsTable PaymentAttemptsTable CommerceKeys')
    db('SubmissionRecords', 'GetItem PutItem UpdateItem', 'FlowSubmissionTable')
    db('History', 'PutItem', 'RequestStatusHistoryTable DocumentHistoryTable AuditLogsTable')
    db('StatusListing', 'Scan', 'RequestStatusHistoryTable')
    db('Drafts', 'GetItem PutItem DeleteItem', 'FlowDraftTable')
    db('Faq', 'Scan PutItem UpdateItem DeleteItem', 'FaqTable')
    db('MessageState', 'UpdateItem', 'MessagesTable')
    indexes = {
        'OrderTable': 'customerPhone orderStatus source shortId',
        'FlowSubmissionTable': 'orderId flowCode',
        'ContactsTable': 'phone-index',
        'RequestStatusHistoryTable': 'orderId submissionId',
        'DocumentTable': 'orderId verificationStatus sourceType',
        'FaqTable': 'category',
        'MessagesTable': 'whatsappMessageId-index',
    }
    db('NamedIndexes', 'Query', ' '.join(table + '/index/' + name for table, names in indexes.items()
                                         for name in names.split()))
    allow('ManualFiles', ['s3:GetObject', 's3:PutObject'], [MEDIA + 'drop-docs/manual/*'])
    allow('IncomingFiles', ['s3:GetObject'], [MEDIA + 'whatsapp/incoming/*'])
    allow('InvoiceCancellation', ['lambda:InvokeFunction'], ['arn:aws:lambda:' + REGIONAL + 'function:wecare-commerce:live'])
    allow('StaffIdentity', ['cognito-idp:AdminGetUser', 'cognito-idp:AdminListGroupsForUser'],
          ['arn:aws:cognito-idp:' + REGIONAL + 'userpool/us-east-1_cSx0RHCIR'])
    allow('OwnLogs', ['logs:CreateLogStream', 'logs:PutLogEvents'],
          ['arn:aws:logs:' + REGIONAL + 'log-group:/aws/lambda/' + FN + ':*'])
    allow('ActiveTracing', ['xray:PutTraceSegments', 'xray:PutTelemetryRecords'], ['*'])
    # Two grants found by the 17 Dec handler call-coverage review (confirmed in source 18 Dec):
    # handler.py _order_number_labels uses dynamodb batch_get_item on the order table, and
    # _get_document_download_url presigns any stored document key, including the WhatsApp flow
    # uploads written by flows/drop_docs.py under drop-docs/flow/.
    allow('OrderBatchRead', ['dynamodb:BatchGetItem'], [TABLE + 'OrderTable'])
    allow('FlowDropDocsRead', ['s3:GetObject'], [MEDIA + 'drop-docs/flow/*'])
    return {
        'reviewOnly': True, 'executionRoleArn': NEW,
        'trust': {'Version': '2012-10-17', 'Statement': [{
            'Effect': 'Allow', 'Principal': {'Service': 'lambda.amazonaws.com'},
            'Action': 'sts:AssumeRole', 'Condition': {'StringEquals': {'aws:SourceAccount': '775261844268'}}}]},
        'runtime': {'Version': '2012-10-17', 'Statement': statements},
        'requiredManagedPolicy': POLICY,  # supplies the F003 signer sts:AssumeRole (Deny other source, Allow this function); not in the inline policy
        'requireExactSigner': SIGNER, 'requireSourceFunction': SOURCE,
    }


if __name__ == '__main__':
    print(json.dumps(proposal(), indent=2))
