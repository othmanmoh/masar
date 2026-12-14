// Minimal SMTP client (no dependencies). Works with Gmail, Outlook, Zoho, Brevo, etc.
// Port 465 = TLS from the start; any other port (587/25) = plain, upgraded with STARTTLS.
import net from 'node:net';
import tls from 'node:tls';
import os from 'node:os';

export const mailEnabled = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

function smtpSession(socket) {
  let buf = '';
  const waiters = [];
  const onData = d => {
    buf += d.toString('utf8');
    // A complete reply ends with a line "NNN text" (space after the code, not "-").
    for (;;) {
      const m = /(^|\r\n)(\d{3}) [^\r\n]*\r\n/.exec(buf);
      if (!m) break;
      const end = m.index + m[0].length;
      const reply = buf.slice(0, end);
      buf = buf.slice(end);
      const w = waiters.shift();
      if (w) w({ code: Number(m[2]), text: reply.trim() });
    }
  };
  const onError = err => { while (waiters.length) waiters.shift()(Promise.reject(err)); };
  socket.on('data', onData);
  socket.on('error', onError);
  const read = () => new Promise(resolve => waiters.push(resolve));
  const cmd = async (line, expect) => {
    if (line != null) socket.write(line + '\r\n');
    const r = await read();
    if (expect && !expect.includes(r.code)) {
      // Never put the line itself in the error: during AUTH it is the (base64) username or password.
      const step = line == null ? 'greeting' : (/^(EHLO|STARTTLS|AUTH|MAIL|RCPT|DATA|QUIT)\b/.exec(line)?.[1] || (line.length > 200 ? 'message' : 'AUTH'));
      throw new Error(`SMTP ${step}: ${r.text}`);
    }
    return r;
  };
  return { cmd, detach: () => { socket.off('data', onData); socket.off('error', onError); } };
}

const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const encodeHeader = s => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);

export async function sendMail({ to, subject, html, text }) {
  const host = process.env.SMTP_HOST, port = Number(process.env.SMTP_PORT) || 587;
  const user = process.env.SMTP_USER, pass = process.env.SMTP_PASS;
  const from = process.env.MAIL_FROM || user;
  const fromAddr = (/<([^>]+)>/.exec(from) || [, from])[1];
  const fromName = from.includes('<') ? from.slice(0, from.indexOf('<')).trim().replace(/^"|"$/g, '') : '';
  const name = os.hostname() || 'localhost';

  let socket = port === 465
    ? tls.connect({ host, port, servername: host })
    : net.connect({ host, port });
  socket.setTimeout(20000, () => socket.destroy(new Error('SMTP timeout')));
  await new Promise((res, rej) => { socket.once(port === 465 ? 'secureConnect' : 'connect', res); socket.once('error', rej); });

  let s = smtpSession(socket);
  try {
    await s.cmd(null, [220]);
    let ehlo = await s.cmd(`EHLO ${name}`, [250]);
    if (port !== 465 && /STARTTLS/i.test(ehlo.text)) {
      await s.cmd('STARTTLS', [220]);
      s.detach();
      socket = tls.connect({ socket, servername: host });
      await new Promise((res, rej) => { socket.once('secureConnect', res); socket.once('error', rej); });
      s = smtpSession(socket);
      await s.cmd(`EHLO ${name}`, [250]);
    }
    await s.cmd('AUTH LOGIN', [334]);
    await s.cmd(b64(user), [334]);
    await s.cmd(b64(pass), [235]);
    await s.cmd(`MAIL FROM:<${fromAddr}>`, [250]);
    await s.cmd(`RCPT TO:<${to}>`, [250, 251]);
    await s.cmd('DATA', [354]);

    const boundary = 'b' + Math.random().toString(36).slice(2);
    const wrap = str => b64(str).replace(/.{1,76}/g, '$&\r\n');
    const msg = [
      `From: ${fromName ? `${encodeHeader(fromName)} <${fromAddr}>` : fromAddr}`,
      `To: <${to}>`,
      `Subject: ${encodeHeader(subject)}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${Date.now()}.${Math.random().toString(36).slice(2)}@${fromAddr.split('@')[1] || 'localhost'}>`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      '',
      `--${boundary}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(text),
      `--${boundary}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(html),
      `--${boundary}--`, '',
    ].join('\r\n');
    await s.cmd(msg + '\r\n.', [250]);
    await s.cmd('QUIT').catch(() => {});
  } finally {
    socket.end();
  }
}

// Sends the 6-digit code. Without SMTP settings the code is printed in the server window (local testing).
export async function sendCode(to, code, lang = 'ar', purpose = 'verify') {
  const ar = lang !== 'en';
  const reset = purpose === 'reset';
  const what = reset
    ? (ar ? 'رمز إعادة تعيين كلمة المرور' : 'Your password reset code')
    : (ar ? 'رمز التحقق' : 'Your verification code');
  const subject = `${what}: ${code}`;
  const ignore = reset
    ? (ar ? 'صالح لمدة 15 دقيقة. إذا لم تطلب تغيير كلمة المرور، تجاهل هذه الرسالة وستبقى كلمة مرورك كما هي.'
          : "Valid for 15 minutes. If you didn't ask to reset your password, ignore this email and your password stays the same.")
    : (ar ? 'صالح لمدة 15 دقيقة. إذا لم تطلبه، تجاهل هذه الرسالة.' : "Valid for 15 minutes. If you didn't ask for it, ignore this email.");
  const text = `${ar ? 'مَسار' : 'Masar'} — ${what}: ${code}\n${ignore}`;
  const html = `<div dir="${ar ? 'rtl' : 'ltr'}" style="font-family:Tahoma,Arial,sans-serif;max-width:420px;margin:auto;padding:24px;color:#1B1F1D">
    <p style="font-size:18px;font-weight:bold;margin:0 0 16px">${ar ? 'مَسار' : 'Masar'}</p>
    <p style="margin:0 0 12px">${what}:</p>
    <p style="font-size:32px;letter-spacing:8px;font-weight:bold;background:#F4F2EC;border-radius:12px;padding:14px;text-align:center;margin:0 0 16px" dir="ltr">${code}</p>
    <p style="color:#6A706C;font-size:13px;margin:0">${ignore}</p>
  </div>`;

  if (!mailEnabled()) {
    console.log(`\n[email] SMTP not configured — code for ${to}: ${code}\n`);
    return;
  }
  await sendMail({ to, subject, html, text });
}
