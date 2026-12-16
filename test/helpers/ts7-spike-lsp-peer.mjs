// Protocol-only peer: the spike CLI owns process creation, enumeration and cleanup.
let pending = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  pending = Buffer.concat([pending, chunk]);
  while (true) {
    const end = pending.indexOf('\r\n\r\n');
    if (end < 0) return;
    const length = Number(/Content-Length: (\d+)/i.exec(pending.subarray(0, end).toString())[1]);
    if (pending.length < end + 4 + length) return;
    const message = JSON.parse(pending.subarray(end + 4, end + 4 + length).toString());
    pending = pending.subarray(end + 4 + length);
    if (message.method === 'exit') { process.exit(0); }
    if (message.id === undefined) continue;
    let result;
    switch (message.method) {
      case 'initialize': result = { capabilities: {} }; break;
      case 'shutdown': result = null; break;
      case 'textDocument/diagnostic': result = { items: [] }; break;
      case 'textDocument/rename': result = { changes: {} }; break;
      case 'workspace/symbol':
      case 'textDocument/references':
      case 'textDocument/implementation':
      case 'textDocument/prepareCallHierarchy':
      case 'callHierarchy/incomingCalls': result = []; break;
    }
    const response = { jsonrpc: '2.0', id: message.id, ...(result === undefined ? { error: { code: -32601, message: 'Method not found' } } : { result }) };
    const body = JSON.stringify(response);
    process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body);
  }
});
