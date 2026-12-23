# Fons Solar doküman eki: Aralık 2026 değişiklikleri

Bu ek iki Word dokümanına işlenecek metindir. Dosyalar repoda ve çalışılan Mac'te bulunmadığı için doğrudan işlenemedi. Son bilinen yerleri `docs/docx-guncelleme-15-10.md` içindedir. Kaynak: `supabase/migrations/20261221*`, `20261222*`, `20261223*`.

# A. Sistem dokümantasyonu

## A.1 Roller

Altı rol vardır. Satın Alma Mühendisi (`satin_alma_muhendisi`) ve Tasarım Mühendisi (`tasarim_muhendisi`) 22.12.2026'da eklendi, ikisi de bütün projeleri görür.

| Rol | Yaptığı iş | Proje kapsamı |
|---|---|---|
| Yönetici (`admin`) | Onay verir, planı düzenler, kullanıcıları yönetir | Bütün projeler |
| Proje Müdürü (`proje_yoneticisi`) | Talebi ve teklifi onaylar, planı düzenler, soruna sorumlu atar | Bütün projeler |
| Satın Alma Mühendisi (`satin_alma_muhendisi`) | Teklif, fiyat ve sipariş girer | Bütün projeler |
| Tasarım Mühendisi (`tasarim_muhendisi`) | Planı görür, atanan sorunları çözer | Bütün projeler |
| Şantiye Şefi (`santiye_sefi`) | Günlük rapor, malzeme talebi, teslim alma, ilerleme, sorun | Tek proje |
| Muhasebe (`muhasebe`) | Satın almanın yalnızca faturalama aşaması | Bütün projeler |

Sistemde satın alma mühendisi yoksa onun adımları ve bildirimleri proje müdürüne düşer.

## A.2 Hesap açma

Hesap şifresiz açılır. Yönetici ya da proje müdürü ad, e-posta ve rolü girer, sistem tek kullanımlık bir bağlantı verir. Kişi bağlantıda şifresini kendisi belirler. Bağlantının süresi dolarsa yönetici Kullanıcılar sayfasındaki "Giriş bağlantısı" düğmesiyle yenisini üretir. Sistem e-posta göndermez. Bağlantı üretimi kullanıcı yönetimi günlüğüne yazılır.

## A.3 Satın alma akışı

| Adım | Kim | Ne olur |
|---|---|---|
| Talep | Şantiye şefi | 1 ile 30 kalem arası malzeme ister |
| Onay | Proje müdürü | Kalem kalem onaylar, reddeder ya da başka miktar önerir |
| Mutabakat | Şantiye şefi | Önerilen miktarı kabul eder ya da başka miktar yazar |
| Son onay | Proje müdürü | Anlaşılan miktarı onaylar, talep satın almaya geçer |
| Teklif | Satın alma | Teklifleri girer, müdüre gönderir |
| Teklif seçimi | Proje müdürü | Teklifi seçer ya da notla geri gönderir |
| Sipariş | Satın alma | Birim fiyat ve sipariş numarasını girer |
| Teslim | Şantiye şefi | Gelen kalemi teslim alır |

Müdür, talebi açan yanıt vermeden miktarı değiştirip onaylayamaz. Bu kural veritabanında uygulanır. Müdürün kendi açtığı talep bu kuralın dışındadır.

## A.4 İş planı

Plan MS Project düzeninde kullanılır. Süre iş günüdür (pazartesi ile cumartesi arası). Planı yönetici ve proje müdürü düzenler, tasarım mühendisi görür, şantiye şefi yalnızca ilerleme girer. Bütün plan değişiklikleri tek işlemle kaydedilir. Kilometre taşı desteklenir.

## A.5 Sorunlar

Her sorunun numarası vardır, ekranda `SRN-014 (NCR)` biçiminde görünür. Durumlar Yeni, İşlemde ve Çözüldü'dür. Sorumluyu yönetici ya da müdür atar, sorumlu kişi de durumu ilerletir.

## A.6 Bildirimler

Kişi başına, kayıt başına tek bildirim satırı vardır; yeni olay aynı satırı günceller. Raporu gelmeyen projeler pazartesi ile cumartesi arası saat 20.00'de müdüre ve yöneticiye bildirilir.

## A.7 Gizlenen ekranlar

Malzeme Listesi, finans ekranları ve Kayıtlar menüde görünmez. Verileri ve kodu durur.

# B. Veritabanı dokümantasyonu

## B.1 Yeni ve değişen kolonlar

| Tablo | Kolon | Açıklama |
|---|---|---|
| `purchase_requests` | `is_multi_item` | Çok kalemli saha talebi |
| `purchase_requests` | `offers_submitted_at` | Tekliflerin müdüre gönderildiği an |
| `purchase_request_items` | `proposed_qty` | Son önerilen miktar |
| `purchase_request_items` | `requester_answer` | `kabul` ya da `karsi`, boşsa yanıt yok |
| `purchase_request_items` | `requester_answer_note` | Yanıtın notu |
| `purchase_request_items` | `approval_status` | `bekliyor`, `mutabakat`, `onaylandi`, `revize_onaylandi`, `reddedildi` |
| `tickets` | `ticket_no` | Sorun numarası, sıradan üretilir, benzersiz |
| `project_tasks` | `is_milestone` | Kilometre taşı |
| `profiles` | `role_key` | İzinli değerlere iki yeni rol eklendi |
| `profiles` | `job_title` | Görünen unvan, yetki vermez, boşsa rol adı gösterilir |
| `user_management_audit` | `action` | İzinli değerlere `password_link_created` eklendi |

## B.2 Yeni fonksiyonlar

| Fonksiyon | Görev |
|---|---|
| `create_purchase_request_multi` | Çok kalemli talep açar |
| `review_purchase_request_items` | Müdürün kalem kararları |
| `respond_purchase_request_items` | Talebi açanın miktar yanıtı |
| `submit_purchase_offers` | Teklifleri müdüre gönderir |
| `decide_purchase_offer` | Teklifi seçer ya da geri gönderir |
| `save_purchase_request_item_pricing` | Fiyat ve sipariş numarası |
| `mark_purchase_request_item_received` | Teslim alma |
| `save_project_plan` | Bütün plan değişikliklerini tek işlemde yazar |
| `get_home_overview` | Genel Bakış'taki proje özeti |
| `get_tickets_list`, `get_ticket_detail`, `get_ticket_assignees` | Sorun okuma |
| `assign_ticket`, `update_ticket_status`, `add_ticket_comment` | Sorun işlemleri |
| `can_access_ticket` | Sorun görünürlüğü |
| `has_purchasing_engineer` | Satın alma mühendisi tanımlı mı |
| `notify_missing_daily_reports` | Eksik rapor bildirimi |

## B.3 Yeni erişim kuralları

| Tablo | Kural | Kime |
|---|---|---|
| `tickets` | `tickets_select_participant` | Sorunla ilgili kişiler |
| `suppliers` | `suppliers_select_purchasing` | Satın alma |
| `daily_reports` | `daily_reports_select_office` | Ofis rolleri |

## B.4 Şantiye şefine ek proje ve eski taleplerin sahibi

- `user_project_access`: şantiye şefine ana projesi dışındaki projeleri açar. Şef onları yalnızca görür; raporu ve ilerlemeyi ana projesine (`profiles.project_id`) girer.
- `create_daily_report_reminders` ve `notify_missing_daily_reports`: ana projesi olan şefte yalnızca ana projeyi sayar.
- Eski tek kalemli taleplerin teklif, pazarlık, sipariş ve teslim fonksiyonları (`submit_purchase_request_for_negotiation`, `save_purchase_request_negotiation`, `advance_purchase_request_to_order`, `save_purchase_request_order`, `complete_purchase_request_delivery`, `complete_project_manager_purchase_request`) satın alma mühendisine de açıktır. Bildirim, tanımlıysa ona gider. Yönetici onayı ve iptal yetkisi değişmedi.
