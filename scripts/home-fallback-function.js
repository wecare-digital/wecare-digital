function handler(event) {
  return {
    statusCode: 404,
    statusDescription: 'Not Found',
    headers: {
      'content-type': {value: 'text/html; charset=utf-8'},
      'cache-control': {value: 'no-store'},
      'x-robots-tag': {value: 'noindex'},
      'x-content-type-options': {value: 'nosniff'},
      'referrer-policy': {value: 'no-referrer'},
      'content-security-policy': {value: "default-src 'none'; frame-ancestors 'none'"},
      'refresh': {value: '0; url=https://wecare.digital/'}
    },
    body: {
      encoding: 'text',
      data: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0; url=https://wecare.digital/"><title>Not Found</title></head><body><a href="https://wecare.digital/">wecare.digital</a></body></html>'
    }
  };
}
