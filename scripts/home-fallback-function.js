function handler(event) {
  return {
    statusCode: 404,
    statusDescription: 'Not Found',
    headers: {
      'content-type': {value: 'text/plain; charset=utf-8'},
      'cache-control': {value: 'no-store'},
      'x-robots-tag': {value: 'noindex'},
      'x-content-type-options': {value: 'nosniff'},
      'referrer-policy': {value: 'no-referrer'},
      'content-security-policy': {value: "default-src 'none'; frame-ancestors 'none'"}
    },
    body: {encoding: 'text', data: 'Not Found'}
  };
}
