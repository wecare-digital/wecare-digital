/**
 * Site Language Lambda — WECARE.DIGITAL
 *
 * Deployed separately from Amplify Gen 2, matching the repository's existing
 * Python Lambda deployment model.
 *
 * Lambda: wecare-site-language
 * Runtime: Python 3.15
 * Region: us-east-1
 *
 * API routes served through https://wecare.digital/api:
 *   GET  /site-language/languages  - dynamic Amazon Translate language list
 *   POST /site-language/translate  - cached translation; source defaults to auto
 *
 * Dedicated execution role: wecare-site-language-scoped-role
 * Required IAM:
 *   translate:ListLanguages
 *   translate:TranslateText
 *   comprehend:DetectDominantLanguage
 *   secretsmanager:GetSecretValue (translation secret only)
 *   kms:Decrypt (translation secret key via Secrets Manager only)
 *   dynamodb:GetItem
 *   dynamodb:PutItem
 *   dynamodb:UpdateItem on stack-wecare-digital-RateLimitTable (daily caps;
 *     required before SITE_LANGUAGE_DAILY_CAP_ENFORCE=true)
 *
 * Cache table:
 *   stack-wecare-digital-SiteLanguageCache
 */
export const siteLanguageLambdaName = 'wecare-site-language';
export const siteLanguageCacheTableName = 'stack-wecare-digital-SiteLanguageCache';
