// Development-only helper: attach to a Chromium instance started with --remote-debugging-port=9222.
// Usage: import { connect } from './scripts/cdp-client.mjs'
export async function connect(port = 9222) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = list.find((page) => page.type === 'page');
  if (!target) throw new Error('No page target found on :' + port);

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const msgId = ++id;
      pending.set(msgId, { resolve, reject });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });

  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result.value;
  };

  const screenshot = async (filePath) => {
    const { writeFile } = await import('node:fs/promises');
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(filePath, Buffer.from(shot.data, 'base64'));
    return filePath;
  };

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  return { target, send, evaluate, screenshot, wait, close: () => ws.close() };
}
