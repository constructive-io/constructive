import { StdioJsonRpcClient } from '../src/drivers/drivers/stdio-rpc.js';
import { createFakeChildProcess } from './_driver-test-helpers.js';

describe('StdioJsonRpcClient', () => {
  it('skips empty lines and decodes a response split inside a UTF-8 character', async () => {
    const child = createFakeChildProcess();
    const onMalformedLine = jest.fn();
    const rpc = new StdioJsonRpcClient(child.child, { onMalformedLine });
    const pending = rpc.request<string>('example');
    const { id } = JSON.parse(child.stdinChunks[0]);
    const response = Buffer.from(`\r\n{"id":${id},"result":"こ"}\r\n`);
    const split = response.indexOf(Buffer.from('こ')) + 1;
    child.stdout.write(response.subarray(0, split));
    child.stdout.write(response.subarray(split));

    await expect(pending).resolves.toBe('こ');
    expect(onMalformedLine).not.toHaveBeenCalled();
    child.emitClose();
  });

  it('discards the rest of an oversized line and keeps the request pending in non-closing mode', async () => {
    const child = createFakeChildProcess();
    const onMalformedLine = jest.fn();
    const rpc = new StdioJsonRpcClient(child.child, {
      maxLineBytes: 64,
      closeOnLineOverflow: false,
      onMalformedLine,
    });
    const pending = rpc.request<string>('example');
    const { id } = JSON.parse(child.stdinChunks[0]);
    child.stdout.write('x'.repeat(65));
    child.stdout.write(`overflow\n{"id":${id},"result":"ok"}\n`);

    await expect(pending).resolves.toBe('ok');
    expect(onMalformedLine).toHaveBeenCalledTimes(1);
    expect(onMalformedLine).toHaveBeenCalledWith(
      'x'.repeat(65),
      expect.objectContaining({ code: -32700 }),
    );
    expect(rpc.isClosed).toBe(false);
    child.emitClose();
  });
});
