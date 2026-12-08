import net from 'node:net';

/** A minimal SMTP server that records every message (including a decoded text/calendar attachment) for assertions. */
export interface Mail {
  to: string[];
  subject: string;
  raw: string;
  ics: string;
}

function decodeBody(headers: string, body: string): string {
  if (/content-transfer-encoding:\s*base64/i.test(headers)) return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
  if (/content-transfer-encoding:\s*quoted-printable/i.test(headers)) {
    return body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
  }
  return body;
}

function parseMail(raw: string, to: string[]): Mail {
  const subject = /^Subject:\s*(.+)$/im.exec(raw)?.[1]?.trim() || '';
  let ics = '';
  for (const part of raw.split(/\r?\n--[^\r\n]+/)) {
    const split = part.search(/\r?\n\r?\n/);
    if (split < 0) continue;
    const headers = part.slice(0, split);
    if (/content-type:\s*text\/calendar/i.test(headers)) ics = decodeBody(headers, part.slice(split).trim());
  }
  return { to, subject, raw, ics };
}

export async function startFakeSmtp(port: number): Promise<{ mails: Mail[]; close: () => void }> {
  const mails: Mail[] = [];
  const server = net.createServer((sock) => {
    let buf = '';
    let inData = false;
    let rcpts: string[] = [];
    sock.write('220 fake ESMTP\r\n');
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      for (;;) {
        if (inData) {
          const end = buf.indexOf('\r\n.\r\n');
          if (end < 0) return;
          mails.push(parseMail(buf.slice(0, end), rcpts));
          buf = buf.slice(end + 5);
          inData = false;
          rcpts = [];
          sock.write('250 OK queued\r\n');
          continue;
        }
        const nl = buf.indexOf('\r\n');
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        const cmd = line.toUpperCase();
        if (cmd.startsWith('EHLO') || cmd.startsWith('HELO')) sock.write('250-localhost\r\n250 8BITMIME\r\n');
        else if (cmd.startsWith('RCPT TO')) {
          rcpts.push(/<([^>]+)>/.exec(line)?.[1] || '');
          sock.write('250 OK\r\n');
        } else if (cmd === 'DATA') {
          inData = true;
          sock.write('354 go\r\n');
        } else if (cmd.startsWith('QUIT')) {
          sock.write('221 bye\r\n');
          sock.end();
        } else sock.write('250 OK\r\n');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { mails, close: () => server.close() };
}
