import type { UserInvite, UserSummary } from "@villa/contracts";
import { useToast } from "../../components/toast.tsx";
import { Button, Card, TextField } from "../../components/ui.tsx";
import { post } from "../../lib/api.ts";
import { formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";

/** Elden iletilecek hazır metin (WhatsApp, e-posta). */
export function inviteMessage(fullName: string, invite: UserInvite) {
  return `Merhaba ${fullName}, yönetim paneline davet edildiniz. Şifrenizi bu bağlantıdan belirleyebilirsiniz:\n\n${invite.link}\n\nBağlantı ${formatDateTime(invite.expiresAt)} tarihine kadar geçerlidir ve yalnız size özeldir.`;
}

/** Davet bağlantısını iletme: kopyala, WhatsApp veya kişinin kendi e-posta programı. */
export function InviteShare({
  invite,
  fullName,
  email,
}: {
  invite: UserInvite;
  fullName: string;
  email: string;
}) {
  const toast = useToast();
  const text = encodeURIComponent(inviteMessage(fullName, invite));
  const copy = () =>
    void navigator.clipboard?.writeText(invite.link).then(
      () => toast("success", "Bağlantı kopyalandı."),
      () => toast("error", "Kopyalanamadı. Bağlantıyı seçip elle kopyalayın."),
    );
  return (
    <div className="stack">
      <p style={{ margin: 0 }}>
        {invite.emailed
          ? `Davet ${email} adresine e-postayla da gönderiliyor. İsterseniz bağlantıyı kendiniz de iletin.`
          : `E-posta gönderimi henüz açık değil, bu yüzden davet e-postası gitmedi. Bağlantıyı ${fullName} kişisine siz iletin.`}
      </p>
      <div className="export-link">
        <TextField
          label="Davet bağlantısı"
          value={invite.link}
          readOnly
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button variant="primary" onClick={copy}>
          Kopyala
        </Button>
      </div>
      <div className="row">
        <a
          className="btn btn-secondary btn-md"
          href={`https://wa.me/?text=${text}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          WhatsApp ile gönder
        </a>
        <a
          className="btn btn-secondary btn-md"
          href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent("Yönetim paneli davetiniz")}&body=${text}`}
        >
          Kendi e-postanızla gönder
        </a>
      </div>
      <p className="field-hint" style={{ margin: 0 }}>
        {formatDateTime(invite.expiresAt)} tarihine kadar ve bir kez kullanılabilir. Bağlantıyı alan
        hesabı açabilir, yalnız davet ettiğiniz kişiye gönderin.
      </p>
    </div>
  );
}

/** Kullanıcı sayfası: davet kabul edilene kadar görünür. Eski bağlantı saklanmaz, yenisi oluşturulur. */
export function InviteCard({ user }: { user: UserSummary }) {
  const m = useAction(() => post<UserInvite>(`/users/${user.id}/invite`), {
    success: "Davet bağlantısı hazır.",
  });
  return (
    <Card title="Davet bekliyor">
      {m.data ? (
        <InviteShare invite={m.data} fullName={user.fullName} email={user.email} />
      ) : (
        <div className="stack">
          <p style={{ margin: 0 }}>
            {user.fullName} henüz şifresini belirlemedi. Bir davet bağlantısı oluşturup WhatsApp ya
            da e-postayla iletin. Yeni bağlantı, önceki daveti geçersiz kılar.
          </p>
          <div className="row">
            <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
              Davet bağlantısı oluştur
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
