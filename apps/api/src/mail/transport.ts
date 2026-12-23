import type { HttpClient } from "../integrations/http.ts";
import { HttpError } from "../integrations/http.ts";

export interface MailMessage {
  /** Outbox satır kimliği: sağlayıcıya tekrar-koruma anahtarı olarak gider (aynı mail iki kez gitmez). */
  idempotencyKey: string;
  from: string;
  to: string;
  replyTo?: string | undefined;
  subject: string;
  html: string;
  text: string;
}

/** Kalıcı hata (yeniden denenmez) mı geçici mi? Kod loglara/DB'ye yazılır; içerik/sır taşımaz. */
export class MailSendError extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(`mail_${code}`);
    this.name = "MailSendError";
  }
}

export interface MailTransport {
  readonly name: string;
  send(message: MailMessage): Promise<{ providerMessageId: string | null }>;
}

/** Resend REST API. Anahtar yalnız ortam değişkeninde; yanıt gövdesi loglanmaz. */
export function resendTransport(http: HttpClient, apiKey: string): MailTransport {
  return {
    name: "resend",
    async send(m) {
      let res;
      try {
        res = await http("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            authorization: `Bearer ${apiKey}`,
            "content-type": "application/json",
            "idempotency-key": m.idempotencyKey,
          },
          body: JSON.stringify({
            from: m.from,
            to: [m.to],
            subject: m.subject,
            html: m.html,
            text: m.text,
            ...(m.replyTo ? { reply_to: m.replyTo } : {}),
          }),
          timeoutMs: 15_000,
          maxBytes: 64 * 1024,
        });
      } catch (err) {
        throw new MailSendError(err instanceof HttpError ? err.code : "network", true);
      }
      if (res.status >= 200 && res.status < 300) {
        let id: string | null;
        try {
          const body = JSON.parse(res.text()) as { id?: unknown };
          id = typeof body.id === "string" ? body.id.slice(0, 120) : null;
        } catch {
          id = null;
        }
        return { providerMessageId: id };
      }
      // 429 ve 5xx geçici; 4xx (geçersiz adres, doğrulanmamış alan adı, yetki) kalıcı.
      throw new MailSendError(`http_${res.status}`, res.status === 429 || res.status >= 500);
    },
  };
}

/**
 * Mail sağlayıcısı henüz yokken (MAIL_DRIVER=paused): kuyruk işlenmez, mailler "bekliyor" kalır.
 * processOutbox bu taşıyıcıda hiç satır almaz; send yine de çağrılırsa geçici hata verir (kayıp yok).
 */
export function pausedTransport(): MailTransport {
  return {
    name: "paused",
    send() {
      return Promise.reject(new MailSendError("paused", true));
    },
  };
}

/** Geliştirme/test: mailleri bellekte tutar. Üretimde env doğrulaması bunu reddeder. */
export class MemoryTransport implements MailTransport {
  readonly name = "memory";
  readonly sent: MailMessage[] = [];
  failNext: MailSendError[] = [];
  async send(m: MailMessage) {
    const fail = this.failNext.shift();
    if (fail) throw fail;
    this.sent.push(m);
    return { providerMessageId: `mem-${this.sent.length}` };
  }
}
