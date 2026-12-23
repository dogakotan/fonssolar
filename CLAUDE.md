# Fons Solar — GES Dashboard

Fons Solar GES (güneş enerji santrali) projelerini uçtan uca takip eden panel.
Backend Supabase (proje ref `bshhgvdzemgfijkzhcrf`, `eu-central-2`, PostgreSQL 17),
frontend bu repodaki React + Vite uygulaması (`src/`, JS, TypeScript değil).
Canlı: https://fonssolar.vercel.app ve yedek https://fonssolar.netlify.app
(`*.vercel.app` bazı Türk servis sağlayıcılarında engelli). `main`'e her push iki
yerde de derlenir.

Bu dosya sistemin **şu anki** halini kısaca anlatır. Tarihli ayrıntılar, eski
hataların hikâyesi ve 18.12.2026'ya kadarki tam not seti
`docs/gecmis/claude-md-arsiv-2026-12-18.md` dosyasında. Bir konuda ayrıntı
gerekirse oraya bak, ama bu dosyaya tarihli log ekleme: mimari değişince ilgili
bölümü güncelle, eskiyen bilgiyi sil.

## Kesin kurallar

1. **Migration onayı zorunlu.** Hiçbir migration'ı SQL'ini gösterip onay almadan
   `apply_migration` ile uygulama. Uygulanan her migration `supabase/migrations/`'a,
   ters SQL'i `supabase/rollback/`'e yazılır.
2. **Geriye dönük uyumluluk.** Çalışan RPC/trigger bozulmaz. Sıra: yeni yapı eklenir →
   frontend geçirilir → eski yapı ayrı bir temizlik migration'ıyla kaldırılır.
3. **Anahtarlar.** `.env` yalnızca `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`.
   `service_role` frontend'de asla kullanılmaz. Şifre/token değerleri sohbete yazılmaz.
4. **Dil/adlandırma.** Arayüz Türkçe. Kod/kolon/fonksiyon adları İngilizce snake_case.
   Tarihler `YYYY-MM-DD`. Para: sayı + ayrı `currency`/`vat_rate` kolonu.
   RPC deseni: `get_*` (okuma), `save_*`/`create_*` (yazma).
5. **RLS.** Rol kontrolü `get_my_role()` (SECURITY DEFINER) üzerinden — `profiles`'ı
   RLS altında doğrudan sorgulamak recursion yaratır. Proje erişimi
   `has_project_access(p_project_id)` üzerinden.
6. **Atomiklik.** Çoklu tabloya yazan formlar tek RPC ile atomik olmalı
   (`save_daily_report`, `create_purchase_request_with_items` deseni).
7. Şema değişikliğinde kullanıcıya `fons_solar_sistem_dokumantasyonu.docx` ve
   `fons_solar_veritabani_dokumantasyonu.docx`'in güncellenmesi gerektiğini hatırlat.
8. **Canlı veri adımları.** Yalnızca ekleme yapan, ters SQL'i hazır ve ROLLBACK
   provası geçmiş adımlarda mesai/yedek koşulu sorulmaz. Mevcut veriyi değiştiren
   veya silen adımlardan önce etkilenen tabloların dışa aktarımı alınır.
9. Yeni SECURITY DEFINER fonksiyonlarda `REVOKE ... FROM PUBLIC, anon` unutulmaz
   (bu projede fonksiyonlar varsayılan olarak herkese EXECUTE alıyor).

### Değişiklik yaparken dikkat
- `supabase.from()` taramasını **çok satırlı** desenle yap
  (`rg -U 'supabase\s*\.\s*from\('`); zincir çağrılar satıra bölünebiliyor.
- Bir tablo/kolon kaldırılırken: `src/` + `tests/` grep'i, DB'de
  `pg_proc.prosrc ilike '%ad%'` taraması **ve** etkilenen RPC'lerin gerçekten
  çağrılması (`select fn(...)`). `CREATE OR REPLACE FUNCTION`'ın hatasız dönmesi
  gövdedeki kolonların var olduğunu kanıtlamaz.
- `project_tasks` kolonu eklenip çıkarılırken dört yer birlikte güncellenir:
  `import-project-excel` ve `export-project-excel` edge fonksiyonları,
  `public/excel/fons-solar-proje-sablonu.xlsx` ve `src/utils/projectExcelImport.js`.
- Bütçe/KPI toplayan her yer `invoices.total_amount_try` kullanır
  (`total_amount` değil). Para gösterimi `inv.currency`'ye göre yapılır.
- Bir özet kartı ile "detaya git" hedefi aynı durum listesini saymalı; yeni bir
  özet kartı eklerken hedef ekranın filtresiyle karşılaştır.
- Yeni bir bildirim türünde alıcının rolünün hedef sekmeye erişimi olduğunu
  (`role_allowed_tabs`) doğrula; yoksa bildirim tıklanınca hiçbir yere gitmez.
- Kısa ömürlü test verisi bırakan Playwright testleri `notifications` satırlarını
  temizlemez; zamanla elle temizlemek gerekir.

## graphify

`graphify-out/` altında kod bilgi grafiği var. Kod sorularında önce
`graphify query "<soru>"`, ilişkiler için `graphify path "<A>" "<B>"`, kavramlar için
`graphify explain "<kavram>"`. Kod değiştirdikten sonra `graphify update .`.
Kullanıcı `/graphify` yazarsa önce Skill tool'u `skill: "graphify"` ile çağır.

## Roller

6 rol, `roles` tablosunda: **admin** (Yönetici), **proje_yoneticisi** (Proje Müdürü), **satin_alma_muhendisi**,
**tasarim_muhendisi**, **santiye_sefi**, **muhasebe**. Yeni rol eklerken `roles` satırı yetmez: `profiles_role_key_check`
listesi, `create-user` edge fonksiyonu, `src/config/roles.js` ve `TabKullanicilar.jsx` birlikte güncellenir.
Ekran tarafındaki yetki kuralları tek yerde: `src/config/roles.js` (`canEditPlan`, `canPriceRequest`…).
- `is_manager=true`: admin, muhasebe (her projeye erişir, yönetici bildirimlerini alır).
- `cross_project=true`: proje_yoneticisi, satin_alma_muhendisi, tasarim_muhendisi (tüm projelere erişir).
- Satın alma mühendisi tanımlı değilse (`has_purchasing_engineer()`) onun adımları ve bildirimleri proje müdürüne düşer.
- santiye_sefi tek projeye bağlıdır (`profiles.project_id`), sahada telefondan, ofiste bilgisayardan kullanır (iki boyutta da test et).
  Başka projeler `user_project_access` ile açılabilir: onları yalnızca görür; rapor, ilerleme ve hatırlatmalar ana projesinde kalır.
- Muhasebe satın alma verisinin yalnızca faturalama aşamasını görür (`*_internal`
  RPC'ler ve RLS ile izole); bütçe verisine erişimi yok.
- Menü ve sekme erişimi tamamen DB'den: `roles.tabs_unrestricted`/`default_tab`,
  `role_allowed_tabs`, `role_sidebar_items(section_key)`, `sidebar_sections`.
  Erişim değiştirmek kod değişikliği gerektirmez; yeni bir menü **anahtarı** eklemek
  `Sidebar.jsx`'e ikon/etiket eklemeyi de gerektirir.
- **Hesap açma şifresizdir:** `create-user` hesabı şifresiz açar ve tek kullanımlık anahtar döner; kişi
  `/hesap-olustur#token_hash=…` bağlantısında şifresini kendisi belirler. Anahtar yalnızca form gönderilince harcanır (bağlantı
  önizlemesi bozmaz). Yeni bağlantı: Kullanıcılar > "Giriş bağlantısı" (`manage-user` `password-link`, yalnızca admin, günlüğe yazılır).
  E-posta gönderilmez.
- `profiles.job_title` yalnızca görünen unvandır (boşsa rol adı); yetki `role_key`'den gelir.
- Test projeleri (`src/utils/testProjects.js`) gizlidir; Genel Bakış'taki "Test projelerini göster" tarayıcı başına açar.
- Kullanıcı düzenleme/şifre/silme yalnızca admin; proje oluşturma/düzenleme/silme
  admin ve proje yöneticisi.

## Frontend

- **Routing:** `/login`, `/hesap-olustur`, `/dashboard/*`. Dashboard **tek bir wildcard
  route** (ayrı `<Route>`'lar remount yaratır). Görünüm URL'den türetilir:
  `/dashboard/{sekme}`, `/dashboard/projeler/{id}/{projeSekmesi}`; açık detay
  modalleri sorgu parametresiyle (`?talep=`, `?ticket=`, `?fatura=`, `?tedarikci=`,
  `src/hooks/useUrlSyncedSelection.js`). `handleTabChange`/`goToProjectTab` state
  set etmez, `navigate()` çağırır.
- **StrictMode tuzağı:** "seçim değişti, üst bileşene bildir" efektleri "ilk render'ı
  atla" sayacıyla değil, "son raporlanan değerle karşılaştır" deseniyle yazılır.
- **Yeni sürüm:** açık sayfa eski parçayı yükleyemezse `src/lib/staleBuild.js` sayfayı bir kez yeniler; olmazsa `ErrorBoundary` "Sayfayı yenile" gösterir.
- **Alt sekmeler** localStorage'da kalıcı (proje-özel anahtarlar `projectId` ile biter);
  açık bir deep-link her zaman önceliklidir.
- **Auth:** `src/context/AuthContext.jsx` (`role`, `isAdmin` = `role==='admin'`,
  `isMuhasebe`, `navigation`). `loading` yalnızca ilk oturum çözümlemesinde true olur
  (token yenilemesinde tüm Dashboard'u unmount etmesin diye).
- **Sayfalar:** her menü sayfası bir `Tab*.jsx`; proje içi sekmeler `ProjeDetay.jsx`'te (Özet, İş Planı, Satın Alma,
  Günlük Raporlar, Sorunlar, Ekip). Üst menüdeki İş Planı ve Günlük Raporlar aynı bileşenleri `ProjeSecici` ile kullanır.
  Sekme anahtarları ve derin bağlantılar eskisiyle aynı. Ağır sekmeler `React.lazy`.
- **Sol menü:** `src/components/layouts/Sidebar.jsx` + `src/lib/menu/sidebarMenu.js` (`MENU_GROUPS`, sıra ve gruplama).
  Hangi rolün neyi gördüğü `role_sidebar_items`'tan gelir. Kayıtlar (11 register) `hidden: true`; sayfaları adresle açılır.
  Finans ekranları ve Malzeme Listesi gizli (`src/config/fieldMode.js`: `HIDE_INVOICE_UI`, `HIDE_MATERIAL_LIST`); veri ve kod durur.
  Bildirimler menüde yok, zildeki "Tümünü gör" ile açılır.
- **Veri çekme:** `useDashboardData` (loading/refreshing/error) ve `useRealtimeRefresh`
  (ekran başına tek Realtime kanalı, 2 sn debounce, 60 sn polling yedeği). Kendi
  sorgusunu yapan alt listeler üst bileşenin `refreshKey`'iyle tazelenir.
- **Ortak görsel dil:** durum rozetleri nokta + kalın metin (`StatusDot`, `Badge.jsx`);
  listeler `PAGE_SIZE=10` + ortak `Pager`. İstisna: Faturalar listesi hâlâ eski
  pill rozetli kendi CSS temasını kullanır.
- **AI asistanı** (`src/components/agent/`) Gemini kullanan bir edge fonksiyona gider;
  istemci 12 MB dosya, 40 mesaj, ~17 MiB istek sınırlarını uygular.

## Modüller

### Günlük saha raporu
`DailyReportForm.jsx` mobil öncelikli, 7 bölüm (Hava/Genel, Personel, Makine, Günün
İşleri, İlerleme, Fotoğraflar, Notlar), DB'de taslak (`daily_report_drafts`).
İlerleme girişi `project_tasks`'tan beslenir, `progress_daily`'e yazılır.
**Kalıcı kararlar:** formda "Malzeme Kullanımı" ve "Sorunlar" bölümü yok (sorunlar
Tickets'tan açılır); geri getirilmesi önerilirse kararı hatırlat.
`daily_report_issues` salt-okunur arşiv. `daily_reports.notes` ve eski sorunlar
`__REPORT_NOTES_META__`/`__ISSUE_META__` önekli JSON paketler; ekranda ham JSON
gösterilmez (`decodeStoredMeta()`). İSG/olay notları kaydediliyor ama gösterilmiyor.
Cron (pazartesi-cumartesi 06:00 UTC) rapor hatırlatması atar.
İndirmeler: gün/hafta/ay PDF'i tarayıcıda üretilir (`periodReport.js`, `exportUtils.js`); `pdf-service` yalnızca `VITE_PDF_SERVICE_URL` tanımlıysa kullanılır (yayında yok).
`saha-fotolari` klasörü herkese açık değil, fotoğraf hep imzalı adresle okunur.

### İş planı ve ilerleme
- Tek kaynak `project_tasks` (`target_qty`, `unit`, `total_progress`, `progress_pct`).
  Görev ya **Durum** (`target_qty=0`, durum elle seçilir) ya **İlerleme** (miktar bazlı)
  ile takip edilir.
- Zincir: `progress_daily` → `project_tasks.progress_pct` → `projects.progress`
  (kategori ağırlıklı, `project_category_weights`; yoksa süre ağırlıklı).
  Frontend bunu yeniden hesaplamaz.
- `TabIsPlan.jsx` üç görünüm (`?view=proje|sade|aylik`): **Gantt Şeması** (`TabIsPlaniProje.jsx`, varsayılan), **Liste**
  (`TabIsPlaniSade.jsx`, telefonda varsayılan, ilerleme girişi `IsPlaniIlerleme.jsx`) ve **Aylık Plan** (salt okunur).
- **Gantt Şeması MS Project gibi kullanılır:** hücreye tıkla ve yaz (F2, Enter aşağı, Tab sağa, oklar), alttaki boş satırın herhangi bir hücresine
  yazınca yeni görev (süre 1 gün, başlangıç proje başlangıcı ya da bugün), Insert seçili satırın üstüne ekler, Delete siler (özet ve miktarlı görevde sorar),
  Ctrl+C/X/V (Excel'den satır yapıştırma; Kimlik hücresi seçiliyse satır olarak ekler), Ctrl+D aşağı doldur, Alt+Shift+sağ/sol girinti (üstteki boş görev özet
  göreve dönüşür), Ctrl+F2 bağla, Ctrl+Z/Y, çubuğu sürükle/uzat/bağla, sağ tık menüsü, çift tık Görev Bilgileri (`src/components/isplani/`).
  Ardıl görevler otomatik kayar (`cascadeSchedule`), başlamış görev oynamaz. Düzenleyenler: admin, müdür (`canEditPlan`); tasarım mühendisi yalnızca görür.
- **Süre iş günüdür** (pazartesi-cumartesi, `src/lib/isPlan/workdays.js`, rapor takvimi de bunu kullanır); pazara denk gelen eski tarihler dokunulana kadar olduğu gibi kalır. Resmî tatil takvimi yok.
  Kilometre taşı `project_tasks.is_milestone` (süre 0); Excel şablonunda bu alan yok, içe aktarılan tek günlük iş 1 gün görünür.
  Saf hesaplar `src/lib/isPlan/msProject.js`; araya giren görevin kodu `codeBetween`.
- Bütün plan yazımı tek RPC'den geçer: `save_project_plan(p_project_id, p_changes)` (insert/update/deps/remove/project, atomik,
  döngü denetimli). Gecikme riskleri işlem sonunda bir kez hesaplanır (`fons.defer_risks`). İlerlemesi olan görev silinemez.
- Ağaç `group_label`'daki ` › ` ayracından (`buildGroupTree`), sıra görev kodundan (`compareTaskCode`) gelir.
- **Sade arayüz dili** (`src/styles/sade.css` `.sd-*`, `isplani.css` `.msp-*`): az renk, 14 px gövde yazısı, renk yalnızca anlam için
  (mavi ilerleme, kırmızı gecikme, yeşil bitti), açık Türkçe etiketler.
- Koruma trigger'ları: şantiye şefi `project_tasks`'ta yalnızca ilerleme/durum/not
  kolonlarını değiştirebilir, `task_dependencies` yazamaz (döngü kontrolü de var).
- `task_dependencies` Zaman Çizelgesi'nde okunur ve (admin/PM) düzenlenir (Öncüller sütunu, oklar).

### Otomatik risk motoru
`fn_recompute_auto_risks(project_id, close_material_risks)`:
- `gorev_gecikmesi`: plan bitişi geçmiş, tamamlanmamış görev; şiddet gecikme gününe
  göre (8+ kritik, 4–7 yüksek, altı orta). Görev %100 olunca, tamamlanınca/iptal
  edilince veya silinince kapanır.
- `malzeme_fazla_talep`: talepler BOM planını aşarsa açılır; yalnızca yönetici onayı
  anında (talep onayı veya BOM artış onayı) kapanır.
- `project_risks.closed_at` trigger'la yönetilir. Riskler Satın Alma > Riskler'de ve
  Genel Proje kartında (yalnızca otomatik olanlar) görünür.

### Satın alma
- **Saha talebi** (`purchase_requests.is_multi_item`, bütün yeni talepler; 1–30 kalem): talep onayı → teklif → sipariş → teslim →
  tamam. Adım ve sıranın kimde olduğu DB durumundan değil kalem/teklif verisinden türer: `src/lib/satinAlma/stage.js`
  (liste, detay ve Genel Bakış aynı fonksiyonu kullanır). RPC sırası: `create_purchase_request_multi` →
  `review_purchase_request_items` (müdür, kalem kalem; miktarı değiştirirse kalem `mutabakat` olur, talebi açan `respond_purchase_request_items` ile kabul eder ya da başka miktar yazar, son onay yine müdürde; yanıt gelmeden miktarı değiştirip onaylamayı RPC reddeder) → `add_purchase_offer` + `submit_purchase_offers` (satın alma) →
  `decide_purchase_offer` (müdür seçer ya da notla geri gönderir) → `save_purchase_request_item_pricing` (fiyat + sipariş no) →
  `mark_purchase_request_item_received`. Ekran: `src/components/satin-alma/` (`TalepListesi`, `TalepDetayModal`, `TeklifPaneli`).
  Aşağıdaki iki zincir yalnızca eski tek kalemli talepler içindir (`EskiTalepIslemleri`).
- **Teklif/pazarlık zinciri** (eski tek kalemli talepler): `teklif_toplama → pazarlik_onay_bekliyor →
  pazarlik → siparis → satin_alindi`. Satın alma mühendisi ya da PM yürütür (iptal yalnızca PM/admin); pazarlığa geçişte admin onayı
  (`review_purchase_request_negotiation_gate`, red `teklif_toplama`'ya döner).
  RPC'ler: `add/delete_purchase_offer`, `submit_purchase_request_for_negotiation`,
  `save_purchase_request_negotiation`, `advance_purchase_request_to_order`,
  `save_purchase_request_order`, `complete_purchase_request_delivery` (tam/eksik/
  hasarlı teslimat), `cancel_purchase_request_negotiation_flow` (her aşamadan iptal).
  UI: `TeklifPazarlikSiparisPanel.jsx`.
- **Eski zincir** (yalnızca 03.09.2026 öncesi talepler): `talep_olusturuldu →
  fiyat_girildi → onay_bekliyor → onaylandi → satin_alindi`. `onaylandi`'den sonra
  PM "Tamamlandı" (`complete_project_manager_purchase_request`). UI'da bu üç ham değer
  `'bekliyor'` kovasına indirgenir; DB filtresinde normalize değil ham `req.status`
  kullanılır.
- `satin_alindi`'den sonra fatura akışı iki zincirde aynı: faturalı (`invoices`) veya
  faturasız (`financial_transactions`) kapatma → `faturasi_kesildi`.
- **Kurallar:** talep kodu (`request_no`, `SAT-YYYY-NNN`) yıl
  bazlı Postgres SEQUENCE'ten sunucuda üretilir; talep aşamasında tutar ₺0 (fiyat
  faturada girilir).
- **BOM planlanan miktar** üç yoldan değişir: onaylı talebin aşımı (otomatik,
  `procurement_item_adjustments`), onaylı değişiklik talebi
  (`create/review_procurement_item_change_request`) ve yeni kalem talebi
  (`create_procurement_item_add_request`). Onaylayıcı rol `approver_role` kolonunda
  (iki belirli admin hesabının talepleri proje yöneticisine düşer; ID'ler fonksiyonda
  sabit yazılı).
- **Malzeme eşleştirme:** listede olmayan serbest metinli talep kalemleri için
  `suggestBomMatches()`/`nameSimilarity()` (`src/utils/satinAlma.js`) öneri üretir;
  onay `link_purchase_request_item_to_bom` ile `bom_item_id` yazar. Eşleşmeler
  `materialMatchKey()` ile önce `bom_item_id`, yoksa isim üzerinden yapılır.

### Fatura, ödeme ve finans
- **Fatura onayı (tek onaylayıcı: proje yöneticisi, admin de yapabilir):** `taslak →
  yönetici_onayında → onaylandı | odeme_bekliyor ↔ kismen_odendi ↔ ödendi |
  duzeltme_bekliyor | reddedildi` (reddedildi nihai). Frontend yalnızca
  `invoice_approvals`'a yazar; `fn_invoice_approval_submitted`/
  `fn_invoice_approval_cascade` (SECURITY DEFINER) `invoices.status`'u taşır.
  Rol × geçiş matrisi tek yerde: `fn_validate_invoice_status_transition`.
  Muhasebe `yönetici_onayında` faturayı kendisi geri çekebilir.
- Ödeme takibi vade tarihinin doluluğundan türer; vadesizler onayda peşin kapanır
  (`paid_amount = total_amount`). Ödemeler `invoice_payments` (kısmi, iptal edilebilir,
  ödeme günü kuru `exchange_rate`, `amount_try`); ödeme para birimi faturayla kilitli.
- Bir talebin tek aktif faturası olur (`invoices_active_purchase_request_id_unique`,
  `WHERE status <> 'reddedildi'`).
- **Yeni fatura/harcama için tek giriş:** `FaturaOlusturModal.jsx` (Faturalı/Faturasız,
  opsiyonel talep, Fons Solar/PV Solution şirket seçici — PV Solution projesizdir).
  `FaturaFormModal.jsx` yalnızca mevcut taslak/düzeltme faturasını düzenler.
- **Ekranlar:** Faturalar (`FaturaListesi.jsx`), Ödeme Takibi (`OdemeTakibi.jsx`,
  faturalı + faturasız tek tabloda), Tedarikçiler, Finans Detay raporu,
  `MuhasebeGenelOzet.jsx` (muhasebenin Genel Bakışı). Muhasebe Ödemeler'i ayrı
  `TabOdemeler.jsx`'te görür.
- **Gerçekleşen maliyet:** `invoices.status IN ('onaylandı','odeme_bekliyor',
  'kismen_odendi','ödendi')`, tutar `total_amount_try`, + faturasız ödemeler.
  `cost_allocations` iki kaynaktan (`invoice_id` XOR `transaction_id`) trigger'la beslenir.
  "Onay bekleyen fatura" her yerde yalnızca `yönetici_onayında` demektir.
- **Kur:** TRY/USD/EUR; `fetchDoviz()` (TCMB, `/tcmb-kurlar` proxy'si).

### Sorunlar (ticket)
Ekranda "Sorun", numara `SRN-014 (NCR)` (`tickets.ticket_no`, `ticketNo()`, bildirimde `fn_ticket_line`), durumlar Yeni / İşlemde / Çözüldü. Bileşenler `src/components/tickets/`.
Okuma ve yazma RPC ile: `get_tickets_list`, `get_ticket_detail`, `assign_ticket` (admin/müdür), `update_ticket_status`
(basla/cozuldu/iptal/yeniden_ac; sorumlu da ilerletebilir), `add_ticket_comment`. Görünürlük `can_access_ticket`.
`tickets.project_id` NULL = genel ticket. Şantiye şefi listesinde
`.or('project_id.eq.<id>,project_id.is.null')` kullanılır (düz `.eq` kendi genel
ticket'larını düşürür). Başka kullanıcının adı `get_profile_names(uuid[])` ile okunur
(`profiles_select` RLS'i engeller). Değişiklikler `fn_ticket_history()` ile loglanır.

### Proje kontrol kayıtları (Register)
11 kayıt türü: RFI, aksiyon, karar, risk, arayüz, doküman, çizim, teknik sunum,
malzeme onayı, değişiklik, hak talebi. Şimdilik **yalnızca okuma**:
`components/register/TabRegister.jsx` (`fixedRegister` ile her menü sayfası bir tür),
`get_register_list` RPC'si (SECURITY INVOKER). Rol bazlı görünürlük
`src/lib/register/registerConfig.js` (`REGISTER_TABS`) ile SQL'deki
`register_view_allowed` aynı olmalı (birim testi karşılaştırır). Uyarılar
`v_register_alerts`. Durum geçmişi `register_status_history`.

### Bildirimler
`notify_role`, `notify_user` ve satın almada `fn_notify_request` (hedef: talep_sahibi / onaylayan / satin_alma) çağrılır.
Kişi başına kayıt başına tek satır vardır, yeni olay satırı günceller ve okunmamış yapar. `event_type` CHECK listesi sabit:
yeni olayda listedeki bir değeri kullan. Metin veritabanında yazılır, ekran aynen gösterir. Rapor gelmeyen projeler pazartesi-cumartesi
20.00'de müdür ve yöneticiye bildirilir (`notify_missing_daily_reports`). Liste ortak: `src/hooks/useNotifications.js`. Zil `NotificationBell.jsx` (sade), tam sayfa `TabBildirimler.jsx`.
Bildirime tıklamak ilgili listeye gidip satırı vurgular (`useHighlightRow`), modal
açmaz. `notifications` REPLICA IDENTITY FULL (DELETE realtime'da yayılsın diye).

### Proje oluşturma ve Excel
"Yeni Proje" birincil yol: `public/excel/fons-solar-proje-sablonu.xlsx` (Şablon v7,
7 sayfa) → `import-project-excel` edge fonksiyonu (Proje ID çakışmasında
güncelle/kopya sorar). İkincil yol sihirbaz (`YeniProjeWizard.jsx` 5 adım,
`ProjeEditWizard.jsx` 6 adım, Riskler yalnızca düzenlemede); taslak localStorage'da.
Gerçek DB yazımı son adımda. Excel işlemleri `exceljs` ile ve gerektiğinde yüklenir.

## Veri modeli

| Modül | Tablolar |
|---|---|
| Proje | projects, project_tasks, project_category_weights, project_risks, task_monthly_plan, task_dependencies |
| Günlük rapor | daily_reports, daily_tasks, personnel_log_entries, machinery_logs, daily_report_photos, daily_report_drafts, daily_report_issues (arşiv), daily_report_material_usage (kullanılmıyor) |
| İlerleme | progress_daily |
| Satın alma | purchase_requests, purchase_request_items, purchase_request_status_log, purchase_offers, procurement_monthly_plan, procurement_items, procurement_item_adjustments, procurement_item_change_requests |
| Fatura ve maliyet | invoices, invoice_approvals, invoice_payments, suppliers, budget_lines, cost_allocations, financial_transactions, financial_transaction_payments |
| Kullanıcı ve menü | roles, role_allowed_tabs, role_sidebar_items, sidebar_sections, profiles, user_project_access, user_management_audit |
| Register | 9 register tablosu, project_register_counters, register_status_history |
| Diğer | notifications, tickets, ticket_comments, ticket_history, ticket_attachments, agent_reports |

View'lar `security_invoker=on`. Kalite kontrol modülü kullanıcı kararıyla tamamen
kaldırıldı; geri eklenmesi önerilirse kararı hatırlat.

## Test

- 5 profil, test projeleri "Ege Enerji İzmir GES – TEST" ve "Kayseri Develi GES";
  canlı müşteri projeleri de aynı DB'de (Kaptan Demir Adana, Diyarbakır, İsdemir).
- Playwright: `npm run test:e2e` (`tests/`, kimlikler `.env.test`'te, gitignore'da).
  Ağ taklitli register testleri: `npx playwright test -c playwright.register-mock.config.js`.
- Birim testleri: `node scripts/test-unit-tz.mjs tests-unit/<dosya>` (üç saat diliminde).
- `npm run lint`, `npm run build`. Yerelde `npm run dev` Vite (5173) + PDF servisi
  (8002, Python ≥ 3.10, `.venv`) başlatır.

## Açık noktalar

- Tam veritabanı yedeği yok (son kısmi yedek 15.10.2026, aynı diskte).
- Register ekranı yalnızca okuma; Aylık İş Planı hücre düzenlemesi (Faz 2) yapılmadı.
- Diyarbakır kablo metrajlarının kaynak belgesi yok (ekran görüntüsüne dayanıyor).
- Kaptan Demir'in 13 veri migration'ı bilerek repoda yok (müşteri verisi); taze bir
  `db reset` bu iki projenin WBS/plan verisini oluşturmaz. Yeniden gündeme getirilmez.
- Sızdırılmış şifre koruması Supabase Pro planı gerektiriyor.
- `esbuild` CVE'si yalnızca yerel dev server'ı etkiliyor (Vite 8'e geçişle kapanır).
- 14.10.2026 F5 metni iki docx'e işlenmedi.
