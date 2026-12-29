### Mail

`@nestjs/mail` mengirim email dari aplikasi Nest: class mail yang dirender dari template HTML yang di-escape, dikirim melalui SMTP atau API email, dan dibaca kembali di test.

> info **Petunjuk** Untuk mengirim email dari queue dalam aplikasi lengkap, dengan retry dan tanpa pengiriman ganda, ikuti [Send emails and run background jobs in Node.js](/tutorials/background-jobs).

Ketika seorang pelanggan melakukan pemesanan di toko online untuk makanan dan perlengkapan kucing, mereka mengharapkan email konfirmasi dalam waktu satu menit: berisi item, total, link ke pesanan, dan invoice dalam bentuk PDF. Mengirim email tersebut dengan baik membutuhkan lebih dari sekadar pemanggilan library SMTP:

- **HTML harus aman.** Nama produk atau nama pelanggan masuk ke dalam markup. Jika tidak di-escape, nama seperti `<script>` atau `&` yang nyasar dapat merusak layout, atau lebih buruk.
- **Mail harus tahan terhadap kegagalan.** Server mail melakukan greylist, rate-limit, dan bisa down. Pengiriman yang gagal di dalam request akan menggagalkan pesanan yang sudah di-commit, atau kehilangan email tersebut.
- **Test harus dapat melihat apa yang dikirim.** Test untuk "pelanggan menerima konfirmasi dengan link ke pesanan" membutuhkan mail yang sudah dirender beserta link-nya, bukan pemanggilan method yang di-mock.

`@nestjs/mail` menangani semua ini. Class mail adalah provider yang dapat di-inject dan merender subject serta body dari data bertipe, sehingga dapat meng-inject provider Anda yang lain, seperti repository atau PDF renderer. Body berasal dari file template HTML, dirender oleh engine bawaan kecil yang meng-escape setiap nilai yang disisipkannya, atau oleh Handlebars atau engine lain yang Anda pasang. Transport mengirimkan hasilnya: SMTP, yang ditulis di atas `node:net` dan `node:tls`, serta Resend, Postmark, SendGrid, dan Amazon SES melalui API HTTP mereka. Test mengganti transport dengan yang in-memory dan membaca mail yang diterimanya. Package ini tidak memiliki dependensi selain Nest itu sendiri.

Dalam tutorial ini, Anda akan menambahkan email konfirmasi pesanan ke API pesanan toko:

- Development menulis setiap mail ke file `.eml` alih-alih mengirimnya.
- Konfirmasi adalah class mail yang merender template HTML, dalam layout yang digunakan bersama oleh setiap mail, dengan invoice terlampir dan logo inline.
- Sebuah route preview menampilkan mail di browser tanpa mengirimnya.
- Mail dikirim setelah pesanan di-commit, melalui outbox, dengan retry dan dead letter.
- Production mengirim melalui SMTP atau Resend, dipilih oleh sebuah environment variable.

#### Installation

Untuk memulai, install dependensi yang diperlukan:

```bash
$ npm i --save @nestjs/mail
```

#### Register the mail module

Daftarkan `MailModule` di root module, di samping `DrizzleModule`. Tutorial mail memerlukan database untuk data pelanggan dan pesanan mereka, serta untuk tabel outbox, yang melaluinya mail [dikirim setelah pesanan di-commit](/application/mail#kirim-setelah-pesanan-di-commit). Pada development, `FileMailTransport` menulis setiap mail ke file di `var/mail` alih-alih mengirimnya, dan `FileTemplateEngine` merender body mail dari file HTML di `mail/templates`. Feature module yang diimpornya dibuat pada bagian-bagian berikut:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { FileMailTransport, FileTemplateEngine, MailModule } from '@nestjs/mail';
import { drizzle } from 'drizzle-orm/node-postgres';
import { join } from 'node:path';
import * as schema from './database/schema.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { OrdersModule } from './orders/orders.module.js';

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      // A pg pool on DATABASE_URL: the customers and orders, and the outbox's tables
      useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL!, schema }),
    }),
    MailModule.forRoot({
      // Development: every mail becomes an .eml file in var/mail instead of leaving the machine
      transport: new FileMailTransport({ directory: 'var/mail' }),
      // Mail bodies are HTML files in mail/templates, wrapped in mail/templates/layout.html
      templates: new FileTemplateEngine({
        dir: join(import.meta.dirname, 'mail/templates'),
        layout: 'layout',
        // Development reads the files for every mail, so edits show up without a restart
        cache: process.env.NODE_ENV === 'production',
      }),
      from: 'Orders <orders@example.com>',
    }),
    OrdersModule,
    NotificationsModule,
  ],
})
export class AppModule {}
```

- `transport`: cara mail keluar dari aplikasi. Setiap transport melakukan extend pada class abstract `MailTransport`, yang juga merupakan injection token-nya, sehingga test menggantinya dengan `overrideProvider(MailTransport)`. `FileMailTransport` untuk development: buka file `.eml` di mail client mana pun untuk melihat persis apa yang akan dikirim. Ia menulis ke disk lokal dan tidak menjangkau siapa pun, sehingga [di production](/application/mail#mengirim-di-lingkungan-produksi) aplikasi beralih ke SMTP atau Resend.
- `templates`: merender mail yang menyebutkan sebuah template. `FileTemplateEngine` membaca file `.html` dari `dir`, dan membungkus setiap mail dalam template `layout`, `mail/templates/layout.html`. `dir` relatif di-resolve terhadap working directory; jika dibangun dari `import.meta.dirname`, ia menunjuk ke samping `app.module.js` yang sudah dikompilasi, di mana pun aplikasi dijalankan. Template yang sudah dikompilasi di-cache. Dengan `cache` nonaktif, seperti di sini di luar production, setiap mail membaca ulang file, sehingga template yang diedit muncul pada mail berikutnya tanpa restart.
- `from`: pengirim default. Sebuah pesan dapat menimpanya.

Kompiler TypeScript tidak menyalin file HTML ke `dist`. Tambahkan template ke [assets](/cli/monorepo#assets) di `nest-cli.json`, sehingga masuk ke `dist/mail/templates`, di samping `app.module.js` yang sudah dikompilasi:

```json
{
  "compilerOptions": {
    "assets": ["mail/templates/**/*"],
    "watchAssets": true
  }
}
```

Dengan `watchAssets`, `nest start --watch` menyalin template ke `dist` setiap kali Anda menyimpannya.

> info **Petunjuk** Tutorial ini membaca `process.env` secara langsung agar tetap singkat. Dalam sebuah aplikasi, muat environment melalui [`@nestjs/config`](/application/configuration) dengan schema validasi, sehingga `DATABASE_URL` atau `SMTP_URL` yang hilang menghentikan aplikasi saat startup, dan baca nilainya dari `ConfigService` di dalam factory.

`MailModule` bersifat global dan menyediakan `Mailer`, yang mengirim mail, serta `MailEvents`, yang melaporkan apa yang terkirim dan apa yang gagal. `transport` yang hilang atau `from` yang tidak valid menghentikan aplikasi saat startup, dengan pesan yang menyebutkan nama opsinya.

#### Menulis email konfirmasi pesanan

Body email berupa template HTML. Nilai ditempatkan di antara kurung kurawal ganda, dan blok seperti `#each` mengulangi bagian template-nya untuk setiap item dalam daftar:

```html
@@filename(mail/templates/order-confirmation.html)
<p>Hi {{ '{' }}{{ '{' }} customer.name {{ '}' }}{{ '}' }},</p>
<p>thank you for your order! We are packing it now.</p>
<table>
  <tr><th>Product</th><th>Qty</th><th>Price</th></tr>
  {{ '{' }}{{ '{' }}#each items{{ '}' }}{{ '}' }}
  <tr>
    <td>{{ '{' }}{{ '{' }} name {{ '}' }}{{ '}' }}</td>
    <td>{{ '{' }}{{ '{' }} quantity {{ '}' }}{{ '}' }}</td>
    <td>{{ '{' }}{{ '{' }} price {{ '}' }}{{ '}' }}</td>
  </tr>
  {{ '{' }}{{ '{' }}/each{{ '}' }}{{ '}' }}
</table>
<p><strong>Total: {{ '{' }}{{ '{' }} total {{ '}' }}{{ '}' }}</strong></p>
<p><a href="{{ '{' }}{{ '{' }} orderUrl {{ '}' }}{{ '}' }}">View your order</a></p>
```

Setiap email dibungkus di dalam layout. Layout tersebut menempatkan email yang telah di-render dengan kurung kurawal rangkap tiga di sekitar `body`, dan menyertakan tanda tangan, sebuah partial yang berada di `mail/templates/partials/signature.html`:

```html
@@filename(mail/templates/layout.html)
<!DOCTYPE html>
<html>
<body>
{{ '{' }}{{ '{' }}{{ '{' }} body {{ '}' }}{{ '}' }}{{ '}' }}
{{ '{' }}{{ '{' }}> signature{{ '}' }}{{ '}' }}
</body>
</html>
```

```html
@@filename(mail/templates/partials/signature.html)
<p>The customer care team</p>
```

Sebuah class email mengimplementasikan `Mailable<TData>`. Method `render()` miliknya menerima data dan mengembalikan subjek, nama template, dan konteksnya, yaitu nilai-nilai yang dibaca oleh template:

```typescript
@@filename(notifications/order-confirmation.mail)
import { Injectable } from '@nestjs/common';
import type { Mailable } from '@nestjs/mail';
import type { Customer } from '../customers/customers.repository.js';
import type { Order } from '../orders/order.js';

export interface OrderConfirmation {
  order: Order;
  customer: Customer;
}

const SHOP_URL = process.env.SHOP_URL ?? 'https://shop.example.com';

@Injectable()
export class OrderConfirmationMail implements Mailable<OrderConfirmation> {
  render({ order, customer }: OrderConfirmation) {
    const price = (cents: number) => `$${(cents / 100).toFixed(2)}`;
    return {
      subject: `Your order #${order.number}`,
      // mail/templates/order-confirmation.html, wrapped in the layout
      template: 'order-confirmation',
      // The values the template shows, ready to insert: prices formatted, the link built
      context: {
        customer,
        items: order.items.map((item) => ({
          name: item.name,
          quantity: item.quantity,
          price: price(item.price * item.quantity),
        })),
        total: price(order.total),
        orderUrl: `${SHOP_URL}/orders/${order.id}`,
      },
    };
  }
}
```

Template ini bersifat bebas logika (logic-less). Template memiliki nilai, blok `#if`, `#unless`, dan `#each`, partial, serta komentar, namun tanpa helper dan tanpa ekspresi: hal yang membutuhkan kode, seperti memformat harga atau membangun tautan, dilakukan di dalam class email pada TypeScript, tempat semuanya memiliki tipe dan dapat diuji. Sintaksnya merupakan subset dari Handlebars (lihat [Sintaks template](/application/mail#sintaks-template)), sehingga template dapat dipindahkan ke [mesin template lain](/application/mail#menggunakan-template-engine-lain) apa adanya.

Kurung kurawal ganda melakukan escape pada nilai. Produk bernama `Feather wand toy <limited edition>` berubah menjadi `Feather wand toy &lt;limited edition&gt;`, dan nama pelanggan tidak dapat menyisipkan markup. Dua aturan membuatnya sulit untuk salah:

- Escaping melindungi konten elemen dan nilai atribut yang diberi tanda kutip, sehingga itulah satu-satunya tempat nilai berkurung kurawal ganda boleh diletakkan. Nilai di dalam tag di tempat lain akan menghasilkan compile error: `href=` yang langsung diikuti nilai, atau nilai yang berdiri di antara atribut. Escaping tidak dapat melindungi kedua tempat tersebut (tanpa tanda kutip, spasi pada nilai akan memulai atribut baru). Beri tanda kutip pada nilai atribut, seperti yang dilakukan tautan di atas. Nilai milik partial diperiksa di tempat partial disertakan, sehingga aturan yang sama berlaku lintas partial, dan template HTML yang dibungkus dalam layout harus berakhir di konten elemen, bukan di dalam tag, komentar, atau elemen `<style>`.
- Kurung kurawal rangkap tiga menyisipkan nilai apa adanya, untuk HTML yang Anda hasilkan sendiri. Dalam tutorial ini, hanya `body` pada layout yang membutuhkannya.

Nilai yang tidak ada di-render sebagai kosong, seperti di Handlebars. Di dalam `#each`, `this` adalah item saat ini, `@index`, `@first`, dan `@last` mendeskripsikan posisinya, dan nama yang tidak dimiliki oleh item akan dicari di konteks template, sehingga sebuah baris dapat menampilkan nilai dari luar daftar. Template yang gagal dikompilasi akan menggagalkan email dengan `MailTemplateError` permanen, yang menyebutkan nama berkas dan posisinya:

```text
order-confirmation.html:5:3: {{ '{' }}{{ '{' }}#each items{{ '}' }}{{ '}' }} is never closed (expected {{ '{' }}{{ '{' }}/each{{ '}' }}{{ '}' }})
```

Tidak ada template teks biasa. Mailer menurunkan bagian teks biasa dari HTML: paragraf, baris tabel, dan tautan sebagai `View your order (https://shop.example.com/orders/…)`. Client email yang tidak menampilkan HTML, serta filter spam, membaca bagian tersebut. Untuk menulisnya sendiri, tambahkan `order-confirmation.txt` di sebelah berkas HTML: mesin akan me-render-nya sebagai bagian teks, dengan sintaks yang sama, tanpa escaping.

Daftarkan class tersebut sebagai provider, seperti injectable lainnya:

```typescript
@@filename(notifications/notifications.module)
import { Module } from '@nestjs/common';
import { OrderConfirmationMail } from './order-confirmation.mail.js';

@Module({
  providers: [OrderConfirmationMail],
})
export class NotificationsModule {}
```

Lalu kirimkan ketika pesanan dibuat. `mailer.send()` menerima class email dan penerima, dan tipe dari `data` berasal dari `render()` milik class tersebut:

```typescript
@@filename(orders/orders.service)
async placeOrder({ customerId, items }: PlaceOrderDto): Promise<Order> {
  const customer = await this.customersRepository.findById(customerId);
  if (!customer) {
    throw new BadRequestException(`Unknown customer "${customerId}"`);
  }
  if (!items?.length) {
    throw new BadRequestException('An order needs at least one item');
  }

  const order = await this.db.transaction((tx) => this.insertOrder(tx, customerId, items));

  // After the commit: never inside the transaction, which would stay open, holding its
  // connection and locks, for as long as the mail server takes to answer
  await this.mailer.send(OrderConfirmationMail, {
    to: { name: customer.name, address: customer.email },
    data: { order, customer },
  });
  return order;
}
```

Penerima adalah sebuah objek dengan `name` dan `address`, sehingga nama dengan koma atau tanda kutip tetap menjadi satu nama tampilan. String juga dapat digunakan, seperti `'Ada Lovelace <ada@example.com>'`, tetapi string tersebut harus memuat tepat satu alamat: daftar yang dipisahkan koma akan melempar error, sehingga nama yang diketik pengguna tidak pernah bisa menambahkan penerima baru. Daftar penerima berupa array.

Buat pesanan dan sebuah berkas akan muncul di `var/mail`. Ini berfungsi, tetapi email dikirim dari request, setelah commit. [Mengirim setelah pesanan di-commit](/application/mail#kirim-setelah-pesanan-di-commit) menjelaskan mengapa hal itu belum cukup baik, dan memperbaikinya.

**Email yang ditulis secara inline.** Email yang cukup kecil untuk ditulis di TypeScript tidak memerlukan berkas template. `render()` mengembalikan `html` sebagai pengganti `template` dan `context`, yang dibangun dengan tagged template `html`:

```typescript
@@filename(notifications/order-confirmation.mail)
return {
  subject: `Your order #${order.number}`,
  html: html`
    <p>Hi ${customer.name},</p>
    <p>thank you for your order! We are packing it now.</p>
    <table>
      ${order.items.map(
        (item) => html`
          <tr>
            <td>${item.name}</td>
            <td>${item.quantity}</td>
            <td>${price(item.price * item.quantity)}</td>
          </tr>`,
      )}
    </table>
    // ...
};
```

`html` melakukan escape pada setiap nilai yang Anda interpolasi, dengan aturan yang sama seperti template: nilai di dalam tag harus berada di dalam nilai atribut bertanda kutip, atau akan melempar error. Template `html` bersarang dan array dari template tersebut, seperti baris tabel, disisipkan apa adanya, dan `unsafeHtml()` menyisipkan HTML yang Anda hasilkan sendiri; namanya sendiri merupakan peringatan. `mailer.send()` juga menerima `html`, untuk pesan yang dikirim tanpa class email.

#### Lampirkan faktur dan pratinjau email

Faktur berupa berkas PDF yang di-render oleh provider kecil. Provider ini menulis PDF secara manual dengan font bawaan agar contoh tetap bebas dari dependensi. Aplikasi nyata menggunakan library PDF atau layanan rendering di sini. Email hanya membutuhkan byte-nya:

```typescript
@@filename(notifications/invoice-pdf)
@Injectable()
export class InvoicePdf {
  render(order: Order, customer: Customer): Buffer {
    const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
    const lines = [
      `Invoice ${order.number}`,
      `Date: ${order.placedAt.slice(0, 10)}`,
      `Bill to: ${customer.name}`,
      '',
      ...order.items.map((item) => `${item.quantity} x ${item.name}  ${money(item.price * item.quantity)}`),
      '',
      `Total: ${money(order.total)}`,
    ];
    // ...
  }
}
```

`render()` mengembalikan lampiran bersamaan dengan template. Faktur adalah lampiran biasa. Logo adalah gambar inline: `cid`-nya menjadikannya bagian dari HTML, yang mereferensikannya sebagai `cid:logo@example.com`. Logo menjadi kepala setiap email, sehingga referensinya diletakkan di layout:

```html
@@filename(mail/templates/layout.html)
<!DOCTYPE html>
<html>
<body>
<p><img src="cid:logo@example.com" alt="Logo" width="120" height="32"></p>
{{ '{' }}{{ '{' }}{{ '{' }} body {{ '}' }}{{ '}' }}{{ '}' }}
{{ '{' }}{{ '{' }}> signature{{ '}' }}{{ '}' }}
</body>
</html>
```

Class email melampirkan logo dan faktur:

```typescript
@@filename(notifications/order-confirmation.mail)
const LOGO = join(import.meta.dirname, 'assets/logo.png');

@Injectable()
export class OrderConfirmationMail implements Mailable<OrderConfirmation> {
  constructor(private readonly invoicePdf: InvoicePdf) {}

  render({ order, customer }: OrderConfirmation) {
    // ...
    return {
      subject: `Your order #${order.number}`,
      // mail/templates/order-confirmation.html, wrapped in the layout
      template: 'order-confirmation',
      // ...
      attachments: [
        // Inline: the layout's <img> references it by its cid
        { cid: 'logo@example.com', path: LOGO },
        { filename: `invoice-${order.number}.pdf`, content: this.invoicePdf.render(order, customer) },
      ],
    };
  }
}
```

Setiap email yang di-render di layout ini melampirkan logo dengan cara yang sama, jika tidak header-nya akan menampilkan gambar rusak. Template mendapatkan satu baris tambahan setelah tautan, `<p>Your invoice is attached.</p>`.

Konten lampiran dapat berupa `Buffer`, string, atau stream, atau dibaca dari `path` lokal saat email dikirim. Content type berasal dari nama berkas, dan nama berkas non-ASCII di-encode agar setiap klien email menampilkannya. Mailer menyusun bagian-bagian sesuai harapan klien email: logo berada di samping HTML, sehingga klien yang menampilkan versi teks tidak mencantumkannya sebagai lampiran.

> warning **Peringatan** Jangan pernah membangun `path` lampiran dari input pengguna. Berkas pada path tersebut akan dilampirkan, apa pun isinya. URL ditolak, tidak diambil.

Saat Anda mengerjakan template, Anda tidak ingin membuat pesanan untuk setiap perubahan. `mailer.render()` me-render class email tanpa mengirimnya. Route khusus development menampilkan hasilnya di browser. Dengan cache template dinonaktifkan, route tersebut menampilkan template yang telah diedit pada refresh berikutnya:

```typescript
@@filename(notifications/mail-preview.controller)
import { Controller, Get, Header } from '@nestjs/common';
import { Mailer } from '@nestjs/mail';
import { OrderConfirmationMail, type OrderConfirmation } from './order-confirmation.mail.js';

const SAMPLE: OrderConfirmation = {
  customer: {
    id: 'sample',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    // ...
  },
  order: {
    id: '00000000-0000-4000-8000-000000000000',
    number: 1001,
    customerId: 'sample',
    items: [
      { productId: 'salmon-kibble-2kg', name: 'Salmon kibble, 2 kg', quantity: 2, price: 2499 },
      { productId: 'feather-wand', name: 'Feather wand toy', quantity: 1, price: 799 },
    ],
    total: 5797,
    placedAt: '2026-09-22T10:00:00.000Z',
  },
};

@Controller('dev/mail')
export class MailPreviewController {
  constructor(private readonly mailer: Mailer) {}

  /** Renders the mail with sample data, without sending it: GET /dev/mail/order-confirmation */
  @Get('order-confirmation')
  @Header('content-type', 'text/html; charset=utf-8')
  async orderConfirmation() {
    const message = await this.mailer.render(OrderConfirmationMail, { data: SAMPLE });

    // Browsers don't resolve cid: references; inline the images as data: URLs instead
    let body = message.html ?? '';
    for (const { cid, contentType, content } of message.attachments) {
      if (cid) {
        body = body.replaceAll(`cid:${cid}`, `data:${contentType};base64,${content.toString('base64')}`);
      }
    }
    return body;
  }
}
```

`render()` mengembalikan `MailMessage` yang sudah jadi: subjek, HTML beserta teks turunannya, lampiran, dan `toMime()` untuk pesan mentah. Penerima bersifat opsional di sini. `render()` juga menerima pesan yang ditulis secara inline, seperti subjek, `template`, dan `context`-nya, untuk mempratinjau template tanpa class email. Daftarkan controller hanya di luar production:

```typescript
@@filename(notifications/notifications.module)
@Module({
  // The preview route renders mail with sample data; production doesn't need it
  controllers: process.env.NODE_ENV === 'production' ? [] : [MailPreviewController],
  providers: [OrderConfirmationMail, InvoicePdf],
})
export class NotificationsModule {}
```

#### Kirim undangan kalender

Slot pengiriman, pemesanan, atau rapat lebih mudah diingat ketika masuk ke kalender pelanggan. Berikan pesan sebuah `calendar`: objek iCalendar (RFC 5545) yang dibuat oleh aplikasi Anda, dan mailer mengirimkannya dengan cara yang dicari klien email untuk sebuah undangan, sehingga mereka menampilkan acara tersebut beserta tombol terima dan tolaknya. `@nestjs/mail` tidak memiliki dependensi, sehingga tidak membuat acara tersebut. [`ical-generator`](https://github.com/sebbo2002/ical-generator) melakukannya, dan itulah yang digunakan pada contoh ini:

```bash
$ npm i --save ical-generator
```

Class email membangun acara dengan `ical-generator` di dalam `render()`, dan mengembalikan `toString()` milik kalender, yaitu teks iCalendar dengan jeda baris dan baris terlipatnya, sebagai `calendar`:

```typescript
@@filename(notifications/delivery-slot.mail)
import { Injectable } from '@nestjs/common';
import { html, type Mailable } from '@nestjs/mail';
import ical, { ICalAttendeeRole, ICalCalendarMethod, ICalEventStatus } from 'ical-generator';

export interface DeliverySlotChange {
  order: Order;
  customer: Customer;
  start: Date;
  end: Date;
  /** Starts at 0, and goes up each time the slot is moved or cancelled */
  revision: number;
  cancelled?: boolean;
}

@Injectable()
export class DeliverySlotMail implements Mailable<DeliverySlotChange> {
  render({ order, customer, start, end, revision, cancelled = false }: DeliverySlotChange) {
    const calendar = ical({
      prodId: '//Example Shop//Orders//EN',
      method: cancelled ? ICalCalendarMethod.CANCEL : ICalCalendarMethod.REQUEST,
    });
    calendar.createEvent({
      // The same id for every version of this event, so a calendar replaces it instead of adding another
      id: `delivery-${order.id}@shop.example.com`,
      sequence: revision,
      start,
      end,
      summary: `Delivery of order #${order.number}`,
      status: cancelled ? ICalEventStatus.CANCELLED : ICalEventStatus.CONFIRMED,
      organizer: { name: 'Example Shop', email: 'orders@shop.example.com' },
      attendees: [{ name: customer.name, email: customer.email, rsvp: true, role: ICalAttendeeRole.REQ }],
    });

    return {
      subject: cancelled ? `Delivery of order #${order.number} cancelled` : `Delivery of order #${order.number}`,
      html: html`<p>Hi ${customer.name}, ${cancelled ? 'the delivery was cancelled.' : 'your order is on its way. Add the delivery to your calendar.'}</p>`,
      // The method comes from the METHOD that ical-generator wrote into the calendar
      calendar: { content: calendar.toString() },
    };
  }
}
```

`calendar` juga merupakan opsi untuk pesan yang ditulis secara inline dan diteruskan ke `mailer.send()`, dan email berbasis template mengembalikannya di samping `template` dan `context`. Opsi ini menerima:

| Field | Deskripsi |
| --- | --- |
| `content` | Objek iCalendar, sebagai string atau byte UTF-8. Harus memuat `BEGIN:VCALENDAR`. |
| `method` | Method iTIP (RFC 5546): `PUBLISH`, `REQUEST`, `REPLY`, `ADD`, `CANCEL`, `REFRESH`, `COUNTER`, atau `DECLINECOUNTER`. Default-nya adalah `METHOD` di dalam `content`, dan jika `content` memilikinya, keduanya harus cocok. |
| `filename` | Nama salinan yang dilampirkan. Default-nya adalah `invite.ics`. |

Kalender yang tidak konsisten dengan dirinya sendiri ditolak dengan `MailMessageError`, sebelum apa pun dikirim: klien email akan mengabaikan undangan yang method-nya tidak cocok, tanpa memberi tahu siapa pun. Mailer menulis acara ke dalam pesan sebanyak dua kali, seperti yang dilakukan `icalEvent` milik nodemailer yang sudah lama teruji pada klien email: sebagai bagian `text/calendar` beserta method-nya di urutan terakhir `multipart/alternative` di samping teks dan HTML (tempat Gmail mencarinya), dan sebagai berkas `.ics` yang dilampirkan untuk klien yang hanya membaca lampiran. Beberapa klien juga mencantumkan bagian pertama tersebut sebagai lampiran tanpa nama.

Untuk memindahkan jadwal pengiriman, kirim ulang email dengan `UID` yang sama (`id` acara) dan `SEQUENCE` yang lebih tinggi (`sequence`-nya), di sini `revision` dinaikkan. Kalender yang sudah menyimpan acara tersebut akan memperbaruinya. Untuk membatalkannya, kirim sekali lagi dengan `SEQUENCE` yang lebih tinggi dan `METHOD:CANCEL`, yang dilakukan email saat `cancelled` diaktifkan:

```typescript
// Moved to a new time
await this.mailer.send(DeliverySlotMail, {
  to: customer.email,
  data: { order, customer, start: newStart, end: newEnd, revision: 1 },
});

// Cancelled
await this.mailer.send(DeliverySlotMail, {
  to: customer.email,
  data: { order, customer, start: newStart, end: newEnd, revision: 2, cancelled: true },
});
```

Tidak setiap provider dapat menambahkan bagian ke dalam pesan. `SmtpTransport`, `SesTransport`, `FileMailTransport`, dan `InMemoryMailTransport` mengirimkan pesan sebagaimana dibuat, sementara `SendGridTransport` mengirimkan acara sebagai entri konten `text/calendar` setelah teks dan HTML, serta sebagai salinan yang dilampirkan. `ResendTransport` dan `PostmarkTransport` tidak memiliki cara untuk menambahkan bagian alternatif, sehingga keduanya mengirimkan acara sebagai satu lampiran `.ics` bertipe `text/calendar` beserta method-nya, yang juga ditampilkan oleh Gmail sebagai undangan.

#### Kirim setelah pesanan di-commit

[Tulis email konfirmasi pesanan](/application/mail#menulis-email-konfirmasi-pesanan) mengirim email dari request, setelah pesanan di-commit. Tiga hal yang bermasalah di sana:

- **Crash di antara commit dan pengiriman menyebabkan email hilang.** Deploy yang me-restart proses pada saat yang salah membuat pesanan yang sudah dibayar tidak memiliki konfirmasi.
- **Gangguan server email menggagalkan request yang sebenarnya sudah berhasil.** Pesanan tersimpan, tetapi pelanggan melihat status 500 dan mungkin memesan ulang.
- **Pelanggan menunggu server email.** Pertukaran SMTP membutuhkan ratusan milidetik, dan server yang lambat ikut memperlama waktu request.

Ini adalah masalah dual-write dari [tutorial outbox](/reliability/outbox), dan outbox (`@nestjs/outbox`, yang dipasang dan disiapkan pada tutorial tersebut) menyelesaikannya. Pesanan dan pesan `order.placed` di-commit dalam satu transaksi, dan relay meneruskan pesan tersebut ke handler yang mengirimkan email. Jika pengiriman gagal, relay mencoba ulang dengan backoff, dan memindahkan pesan yang tidak pernah berhasil ke tabel dead-letter. Outbox menyimpan pesan-pesannya di database PostgreSQL aplikasi, berdampingan dengan pesanan, melalui store-nya, `PostgresOutboxStore` dari `@nestjs/outbox/postgres`, pada database yang didaftarkan oleh [`@nestjs/drizzle`](/data/drizzle). Store membuat tabel-tabelnya dalam schema tersendiri saat aplikasi dimulai; [Simpan pesan di database Anda](/reliability/outbox#simpan-pesan-di-basis-data-anda) pada tutorial outbox membahasnya beserta cara menerapkan migrasinya di production.

Bagian ini menampilkan transaksi pesanan dua kali: pertama dengan Drizzle, yang merupakan jalur utama tutorial ini, lalu di bawah "Dengan TypeORM" di akhir bagian, transaksi yang sama untuk aplikasi yang menggunakan TypeORM sebagai ORM-nya. Pilih salah satu dari keduanya.

Daftarkan `OutboxModule`, serta store sebagai provider dari root module: sebuah factory yang meng-inject database Drizzle dan registry `OutboxStorage`, tempat store mendaftarkan dirinya sendiri. Tanpa itu, outbox akan menyimpan pesan-pesannya di memori, dan kehilangannya saat restart:

```typescript
@@filename(app.module)
@Module({
  imports: [
    // ...
    OutboxModule.forRootAsync({
      useFactory: () => ({
        relay: { enabled: process.env.OUTBOX_RELAY !== 'off' },
        // A mail server that is down for a while doesn't lose the confirmation
        retry: { attempts: 10, backoff: { delay: '10s', maxDelay: '10m' } },
      }),
    }),
    // ...
  ],
  providers: [
    {
      // Messages and inbox records in your database, in a schema of their own (nest_outbox)
      provide: PostgresOutboxStore,
      inject: [getDrizzleToken(), OutboxStorage],
      useFactory: (db: Database, outboxStorage: OutboxStorage) =>
        new PostgresOutboxStore({ executor: fromDrizzle(db) }, outboxStorage),
    },
  ],
})
export class AppModule {}
```

`OrdersService` menambahkan pesan alih-alih mengirim email, dengan `tx` dari Drizzle, sehingga pesan ikut di-commit atau di-rollback bersama pesanan:

```typescript
@@filename(orders/orders.service)
async placeOrder({ customerId, items }: PlaceOrderDto): Promise<Order> {
  if (!(await this.customersRepository.findById(customerId))) {
    throw new BadRequestException(`Unknown customer "${customerId}"`);
  }
  if (!items?.length) {
    throw new BadRequestException('An order needs at least one item');
  }

  const order = await this.db.transaction(async (tx) => {
    const order = await this.insertOrder(tx, customerId, items);
    // Same transaction: the confirmation mail is queued only if the order commits
    await this.outbox.add(tx, { topic: 'order.placed', payload: order });
    return order;
  });

  this.outbox.notify(); // send now instead of at the next poll
  return order;
}
```

Handler mengirimkan email:

```typescript
@@filename(notifications/order-mails.handler)
import { Injectable } from '@nestjs/common';
import { MailError, Mailer } from '@nestjs/mail';
import { NonRetryableMessageError, OnOutboxMessage, type OutboxHandlerContext } from '@nestjs/outbox';
import { CustomersRepository } from '../customers/customers.repository.js';
import type { Order } from '../orders/order.js';
import { OrderConfirmationMail } from './order-confirmation.mail.js';

@Injectable()
export class OrderMailsHandler {
  constructor(
    private readonly mailer: Mailer,
    private readonly customersRepository: CustomersRepository,
  ) {}

  // Runs after the order committed. The inbox skips messages this consumer already handled.
  @OnOutboxMessage('order.placed', { consumer: 'order-confirmation-mail' })
  async sendConfirmation(order: Order, { message, signal }: OutboxHandlerContext) {
    const customer = await this.customersRepository.findById(order.customerId);
    if (!customer) {
      throw new NonRetryableMessageError(`Customer ${order.customerId} not found`);
    }

    try {
      await this.mailer.send(OrderConfirmationMail, {
        to: { name: customer.name, address: customer.email },
        data: { order, customer },
        // Over SMTP, a redelivery of this message keeps its Message-ID; Resend gets the
        // key as its Idempotency-Key and refuses the duplicate
        idempotencyKey: message.id,
        signal,
        // The outbox retries with its own backoff, and dead-letters what never succeeds
        retry: false,
      });
    } catch (error) {
      // A refused address or sender won't be accepted later: dead-letter it now
      if (error instanceof MailError && error.permanent) {
        throw new NonRetryableMessageError(error.message, { cause: error });
      }
      throw error;
    }
  }
}
```

Daftarkan handler di `NotificationsModule`, yang mengimpor `CustomersModule` untuk repository-nya:

```typescript
@@filename(notifications/notifications.module)
@Module({
  imports: [CustomersModule],
  // The preview route renders mail with sample data; production doesn't need it
  controllers: process.env.NODE_ENV === 'production' ? [] : [MailPreviewController],
  providers: [OrderConfirmationMail, InvoicePdf, OrderMailsHandler],
})
export class NotificationsModule {}
```

Setiap opsi pada pemanggilan `send()` memiliki peran masing-masing:

- **`idempotencyKey`.** Outbox mengirimkan setidaknya satu kali: relay yang crash setelah mengirim, sebelum mencatatnya, akan mengirim ulang. Key ini mengidentifikasi email di seluruh pengiriman tersebut. Header `Message-ID` diturunkan darinya, sehingga melalui SMTP pesan duplikat membawa id yang sama, yang digunakan Gmail dan penerima lain untuk mengabaikannya. `ResendTransport` mengirim key tersebut sebagai `Idempotency-Key` milik Resend, dan Resend menolak duplikat selama 24 jam. Postmark, SendGrid, dan SES menetapkan `Message-ID` sendiri dan tidak memiliki idempotency key, sehingga dengan layanan tersebut pengiriman ulang dapat sampai ke pelanggan dua kali.
- **`signal`.** Relay membatalkannya ketika handler melampaui `publishTimeout`. Mailer menghentikan pertukaran SMTP atau request HTTP.
- **`retry: false`.** Mailer secara default mencoba ulang kegagalan sementara sebanyak tiga kali dengan backoff. Di sini outbox sudah mencoba ulang dalam hitungan menit alih-alih detik, sehingga mailer melakukan satu percobaan per pengiriman. Mencoba ulang di kedua lapisan akan melipatgandakan jumlah percobaan.

Setiap error yang dilempar oleh package ini merupakan turunan dari `MailError`, dan flag `permanent`-nya menunjukkan apakah pengiriman ulang pesan yang sama dapat berhasil. Balasan SMTP 4xx (greylisting, kotak masuk penuh), 429 dari provider HTTP, timeout, atau koneksi terputus bersifat sementara: handler melemparnya kembali, dan outbox mencoba ulang. Balasan 5xx, seperti `550 5.1.1 User unknown`, bersifat permanen: handler melempar `NonRetryableMessageError`, dan outbox langsung memasukkan pesan ke dead-letter alih-alih mencoba sepuluh kali lagi.

Ketika SMTP menolak salah satu dari beberapa penerima, transaksi di-reset sebelum pesan dikirim, sehingga error selalu berarti tidak ada yang menerimanya, dan percobaan ulang outbox tidak dapat mengirimkan dua kali. Satu-satunya pengecualian: koneksi terputus setelah pesan ditransmisikan, sebelum server menjawab. Mailer tidak dapat mengetahui apakah server menyimpannya, melaporkan error sementara, dan percobaan ulang mengirimkannya kembali dengan `Message-ID` yang sama.

**Dengan TypeORM.** Transaksi pesanan yang sama untuk aplikasi yang menggunakan TypeORM sebagai ORM-nya. Drizzle tetap menjadi jalur tutorial ini: gunakan kode ini sebagai pengganti kode Drizzle di atas, bukan berdampingan dengannya. Outbox menyimpan pesan-pesannya melalui store yang sama pada data source TypeORM, seperti yang ditunjukkan pada [Simpan pesan di database Anda](/reliability/outbox#simpan-pesan-di-basis-data-anda) di tutorial outbox. Aplikasi contoh menyimpan versi ini di `src/typeorm`, berdampingan dengan kode Drizzle tutorial, dengan customer, product, dan order sebagai entity.

`TypeOrmModule` menggantikan `DrizzleModule` di root module, dengan opsi yang digunakan bersama oleh CLI TypeORM, dan factory store meng-inject `DataSource`-nya melalui `fromTypeOrm()`:

```typescript
@@filename(typeorm/app.module)
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      // The entities and migrations the CLI uses; migrations run on deploy (`migration:run`)
      useFactory: () => ({ ...dataSourceOptions, url: process.env.DATABASE_URL }),
    }),
    // ...
    OutboxModule.forRootAsync({
      useFactory: () => ({
        relay: { enabled: process.env.OUTBOX_RELAY !== 'off' },
        // A mail server that is down for a while doesn't lose the confirmation
        retry: { attempts: 10, backoff: { delay: '10s', maxDelay: '10m' } },
      }),
    }),
    // ...
  ],
  providers: [
    {
      // Messages and inbox records in your database, in a schema of their own (nest_outbox)
      provide: PostgresOutboxStore,
      inject: [DataSource, OutboxStorage],
      useFactory: (dataSource: DataSource, outboxStorage: OutboxStorage) =>
        new PostgresOutboxStore({ executor: fromTypeOrm(dataSource) }, outboxStorage),
    },
  ],
})
export class AppModule {}
```

`OrdersService` membuka transaksinya dengan data source, dan meneruskan entity manager milik transaksi tersebut ke `outbox.add()`, berdampingan dengan penulisan datanya sendiri. Parameter tipe outbox adalah `EntityManager` milik TypeORM:

```typescript
@@filename(typeorm/orders.service)
@Injectable()
export class OrdersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly customersRepository: CustomersRepository,
    private readonly outbox: Outbox<EntityManager>,
  ) {}

  async placeOrder({ customerId, items }: PlaceOrderDto): Promise<Order> {
    // ... check the customer and the items, as in the Drizzle version

    const order = await this.dataSource.transaction(async (manager) => {
      const order = await this.insertOrder(manager, customerId, items);
      // The transaction's EntityManager: the confirmation mail is queued only if the order commits
      await this.outbox.add(manager, { topic: 'order.placed', payload: order });
      return order;
    });

    this.outbox.notify(); // send now instead of at the next poll
    return order;
  }

  private async insertOrder(manager: EntityManager, customerId: string, items: PlaceOrderDto['items']): Promise<Order> {
    const found = await manager.findBy(ProductEntity, { id: In(items.map((item) => item.productId)) });
    // ... price the lines and total them, as in the Drizzle version
    // The database numbers the order from its sequence: 1001, 1002, ...
    const { generatedMaps } = await manager.insert(OrderEntity, { id, customerId, items: lines, total, placedAt });
    const { number } = generatedMaps[0] as Pick<OrderEntity, 'number'>;
    return { id, number, customerId, items: lines, total, placedAt: placedAt.toISOString() };
  }
}
```

`OrderEntity` mendeklarasikan `number` sebagai kolom identitas (`generated: 'identity'`), sehingga `manager.insert()` mengembalikan nomor yang ditetapkan database di dalam `generatedMaps`. Entity tidak dapat menentukan dari mana sequence dimulai, sehingga migrasi seed pada contoh me-restart-nya di 1001, berdampingan dengan customer dan product yang disisipkannya. Handler dan `NotificationsModule` tetap seperti semula; `CustomersRepository` membaca customer dengan TypeORM, seperti bagian lain dari aplikasi.

#### Mengirim di lingkungan produksi

Lingkungan pengembangan menulis berkas ke disk lokal yang hilang saat container diganti; produksi membutuhkan transport yang sebenarnya. Pilih dari environment variable, sehingga build yang sama dapat berjalan di mana saja:

```typescript
@@filename(mail-transport)
import { FileMailTransport, ResendTransport, SmtpTransport, type MailTransport } from '@nestjs/mail';
import { readFileSync } from 'node:fs';

/**
 * The transport for this environment: `file` in development (the default), `smtp` or
 * `resend` in production. Missing settings fail at startup, naming the variable.
 */
export function mailTransport(env: NodeJS.ProcessEnv = process.env): MailTransport {
  switch (env.MAIL_TRANSPORT ?? 'file') {
    case 'file':
      return new FileMailTransport({ directory: env.MAIL_DIRECTORY ?? 'var/mail' });
    case 'smtp':
      return new SmtpTransport({
        url: required(env, 'SMTP_URL'), // smtp://user:password@smtp.example.com:587
        pool: true,
        // A private CA, e.g. for a relay inside the company network
        ...(env.SMTP_CA_FILE && { tls: { ca: readFileSync(env.SMTP_CA_FILE) } }),
      });
    case 'resend':
      return new ResendTransport({ apiKey: required(env, 'RESEND_API_KEY') });
    default:
      throw new Error(`MAIL_TRANSPORT must be "file", "smtp" or "resend" (got "${env.MAIL_TRANSPORT}")`);
  }
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) {
    throw new Error(`${name} is required when MAIL_TRANSPORT is "${env.MAIL_TRANSPORT}"`);
  }
  return value;
}
```

Bangun transport di dalam `forRootAsync()`. Factory dijalankan saat startup, sehingga salah ketik pada `MAIL_TRANSPORT` atau tidak adanya `SMTP_URL` akan menghentikan aplikasi di sana alih-alih membuat email pertama gagal:

```typescript
@@filename(app.module)
MailModule.forRootAsync({
  // Runs at startup: a bad MAIL_TRANSPORT or a missing SMTP_URL stops the app there
  useFactory: () => ({
    transport: mailTransport(),
    templates: new FileTemplateEngine({
      dir: join(import.meta.dirname, 'mail/templates'),
      layout: 'layout',
      cache: process.env.NODE_ENV === 'production',
    }),
    from: process.env.MAIL_FROM ?? 'Orders <orders@example.com>',
  }),
}),
```

**SMTP.** `SmtpTransport` berkomunikasi melalui protokol SMTP secara langsung, di atas `node:net` dan `node:tls`:

- **Enkripsi.** Pada port 587, koneksi ditingkatkan menggunakan STARTTLS, dan server yang tidak menawarkan STARTTLS akan ditolak daripada dikirim dalam teks biasa. `startTls: 'opportunistic'`, nilai default untuk localhost, hanya meningkatkan koneksi ketika server menawarkannya, sedangkan `'never'` tetap dalam teks biasa, untuk relay di jaringan tepercaya. Pada port 465 (`smtps://`), koneksi menggunakan TLS sejak byte pertama. Sertifikat diverifikasi terhadap nama host; `tls.ca` menambahkan CA privat. Kredensial tidak pernah dikirim melalui koneksi yang tidak terenkripsi, kecuali ke localhost.
- **Autentikasi.** Menggunakan AUTH PLAIN atau LOGIN, mana pun yang ditawarkan server, dan `authMethod` memaksa salah satunya. Untuk Gmail dan Microsoft 365, teruskan access token OAuth sebagai `accessToken` di dalam `auth` untuk XOAUTH2. Access token OAuth kedaluwarsa, biasanya setelah satu jam, sehingga `accessToken` juga dapat berupa fungsi yang mengembalikannya, atau promise dari token tersebut: fungsi ini dipanggil untuk setiap koneksi baru dan dapat mengambil token baru. `name` menetapkan nama yang digunakan transport untuk memperkenalkan dirinya dalam `EHLO`; nilai default-nya adalah nama host mesin jika sudah fully qualified, atau alamat IP-nya jika tidak.
- **Pooling.** `pool: true` menjaga hingga lima koneksi tetap terbuka dan menggunakannya kembali, alih-alih melakukan handshake TCP dan TLS untuk setiap email. Sebuah objek mengatur batasannya: `maxConnections` (default 5; pengiriman selanjutnya menunggu koneksi yang tersedia), `maxMessages` (default 100, setelah itu koneksi diganti), dan `idleTimeout` (default `'30s'`, setelah itu koneksi yang menganggur ditutup). Setiap koneksi mengirim `QUIT` saat aplikasi dimatikan.
- **Balasan.** Balasan 4xx adalah `MailSmtpError` yang bersifat sementara (transient), sedangkan balasan 5xx bersifat permanen. Keduanya membawa `code` balasan, kode yang diperluas (seperti `5.1.1`), dan teks dari server.

Untuk menandatangani email dengan DKIM saat server SMTP Anda tidak melakukannya, tambahkan `dkim` dengan domain (`domainName`), selector (`keySelector`), dan kunci privat (`privateKey`, dalam format PEM atau `KeyObject`). Kunci RSA menandatangani dengan `rsa-sha256`, sedangkan kunci Ed25519 dengan `ed25519-sha256` (RFC 8463); belum semua penerima memverifikasi tanda tangan Ed25519, dan transport hanya menandatangani dengan satu kunci, sehingga RSA adalah pilihan yang aman kecuali Anda yakin server penerima mendukungnya. Tanda tangan mencakup From, Reply-To, To, Cc, Subject, Date, Message-ID, dan header MIME, ditambah header kustom pesan; `dkim.headers` menggantikan daftar tersebut. From selalu ditandatangani, dan dicantumkan satu kali lebih banyak daripada kemunculannya dalam pesan, sehingga header From kedua yang ditambahkan di bawah tanda tangan akan merusaknya. HTTP provider menandatangani sendiri dengan domain Anda yang telah terverifikasi.

**HTTP provider.** `ResendTransport`, `PostmarkTransport`, `SendGridTransport`, dan `SesTransport` memanggil API provider menggunakan `fetch`, dan tidak memerlukan SDK. Opsi `fetch` menggantikan fungsi global, untuk melewati proxy atau melakukan stub API dalam pengujian. `SesTransport` menandatangani request-nya dengan AWS Signature Version 4, dan menerima credential provider dari AWS SDK, seperti instance role, sebagai `credentials`. Dari keempatnya, hanya Resend yang mendukung idempotency key. Resend dan SendGrid memerlukan setidaknya satu penerima `to`: email yang hanya berisi `cc` atau `bcc` gagal dengan `MailMessageError` sebelum request dikirim.

**Alamat terinternasionalisasi.** Domain dengan karakter non-ASCII (`zoë@kočka.example`) dikonversi ke bentuk ASCII-nya (IDNA, `xn--...`) untuk setiap transport, sehingga tidak ada server yang perlu mendukungnya. Bagian lokal non-ASCII, sebelum tanda `@`, tidak dapat dikonversi: melalui SMTP, ini memerlukan ekstensi SMTPUTF8 dari server. `SmtpTransport` menggunakan SMTPUTF8 jika server menawarkannya, dan jika tidak, gagal dengan `MailConnectionError` permanen sebelum mengirim apa pun: `The SMTP server ... doesn't support SMTPUTF8, which an address with non-ASCII characters needs`. HTTP provider menerima alamat apa adanya, dan apakah mereka menerimanya bergantung pada provider tersebut.

Gunakan `app.enableShutdownHooks()` di `main.ts`, agar proses deploy membiarkan relay menyelesaikan email yang sedang dikirim, lalu menutup pool SMTP setelahnya.

#### Mengirim dalam bahasa pelanggan

Toko ini menjual dalam bahasa Inggris dan Polandia. Pelanggan memilih bahasa saat mendaftar, dan tabel `customers` menyimpannya di kolom `locale`: `en` atau `pl`. Mailer meneruskan locale dari setiap pengiriman ke template engine, yang memilih template yang sesuai.

Terjemahkan template-nya: tambahkan `order-confirmation.pl.html` di sebelah versi bahasa Inggris.

```html
@@filename(mail/templates/order-confirmation.pl.html)
<p>Cześć {{ '{' }}{{ '{' }} customer.name {{ '}' }}{{ '}' }},</p>
<p>dziękujemy za zamówienie! Właśnie je pakujemy.</p>
<table>
  <tr><th>Produkt</th><th>Ilość</th><th>Cena</th></tr>
  {{ '{' }}{{ '{' }}#each items{{ '}' }}{{ '}' }}
  <tr>
    <td>{{ '{' }}{{ '{' }} name {{ '}' }}{{ '}' }}</td>
    <td>{{ '{' }}{{ '{' }} quantity {{ '}' }}{{ '}' }}</td>
    <td>{{ '{' }}{{ '{' }} price {{ '}' }}{{ '}' }}</td>
  </tr>
  {{ '{' }}{{ '{' }}/each{{ '}' }}{{ '}' }}
</table>
<p><strong>Razem: {{ '{' }}{{ '{' }} total {{ '}' }}{{ '}' }}</strong></p>
<p><a href="{{ '{' }}{{ '{' }} orderUrl {{ '}' }}{{ '}' }}">Zobacz zamówienie</a></p>
<p>Fakturę znajdziesz w załączniku.</p>
```

Untuk locale `pl`, `FileTemplateEngine` merender `order-confirmation.pl.html`, dan untuk locale lainnya, atau jika tidak ada, `order-confirmation.html`. Locale regional akan mencoba dirinya sendiri terlebih dahulu, lalu bahasanya: untuk `pt-BR`, engine mencari `order-confirmation.pt-BR.html`, lalu `order-confirmation.pt.html`. Partial dan layout dicari dengan cara yang sama, sehingga layout tetap digunakan bersama, dan tanda tangan bahasa Polandia menjadi partial tersendiri:

```html
@@filename(mail/templates/partials/signature.pl.html)
<p>Zespół obsługi klienta</p>
```

Teks email adalah prosa, sehingga diterjemahkan per berkas: penerjemah melihat keseluruhan email dan menulis kalimat bahasa Polandia alih-alih mengisi kunci satu per satu. Apa yang dihitung oleh class email tetap bergantung pada locale: subjek, nama berkas faktur, dan harga. Semua itu berasal dari `@nestjs/i18n`, yang dibahas secara mendalam di [bab internasionalisasi](/application/i18n). Tambahkan katalog untuk email, satu per bahasa:

```json
@@filename(i18n/en/mail.json)
{
  "orderConfirmation": {
    "subject": "Your order #{number}",
    "invoiceFile": "invoice-{number}.pdf"
  }
}
```

```json
@@filename(i18n/pl/mail.json)
{
  "orderConfirmation": {
    "subject": "Twoje zamówienie #{number}",
    "invoiceFile": "faktura-{number}.pdf"
  }
}
```

Daftarkan bentuk katalog tersebut agar kunci diperiksa saat kompilasi, dan daftarkan `I18nModule` di sebelah `MailModule`:

```typescript
@@filename(i18n/translations)
import type mail from './en/mail.json';

export interface Translations {
  mail: typeof mail;
}

declare module '@nestjs/i18n' {
  interface I18nTypes {
    translations: Translations;
  }
}
```

```typescript
@@filename(app.module)
@Module({
  imports: [
    // ...
    I18nModule.forRoot({
      defaultLocale: 'en',
      supportedLocales: ['en', 'pl'],
      loader: new JsonI18nLoader({ path: join(import.meta.dirname, 'i18n') }),
    }),
    MailModule.forRootAsync({
      // ...
    }),
    // ...
  ],
})
export class AppModule {}
```

Tambahkan juga katalog tersebut ke aset di `nest-cli.json` (`i18n/**/*.json`), seperti yang ditunjukkan pada bab internasionalisasi.

Class email adalah sebuah provider, sehingga menyuntikkan `I18nService` di sebelah renderer faktur. `render()` menerima argumen kedua, konteks render, yang `locale`-nya adalah yang diteruskan ke `send()`, sekaligus yang diteruskan mailer ke template engine. Properti `to`-nya berisi penerima yang telah di-parse, dan kosong untuk pratinjau yang dirender tanpa penerima:

```typescript
@@filename(notifications/order-confirmation.mail)
type Key = keyof Translations['mail']['orderConfirmation'];

const SHOP_URL = process.env.SHOP_URL ?? 'https://shop.example.com';
const LOGO = join(import.meta.dirname, 'assets/logo.png');

@Injectable()
export class OrderConfirmationMail implements Mailable<OrderConfirmation> {
  constructor(
    private readonly i18nService: I18nService,
    private readonly invoicePdf: InvoicePdf,
  ) {}

  render({ order, customer }: OrderConfirmation, { locale }: MailRenderContext) {
    // Mail is sent outside the customer's request, so the locale is always passed explicitly
    const t = (key: Key, args?: Record<string, unknown>) =>
      this.i18nService.t(`mail.orderConfirmation.${key}`, { locale, args });
    const price = (cents: number) =>
      this.i18nService.formatNumber(cents / 100, { locale, style: 'currency', currency: 'USD' });
    return {
      subject: t('subject', { number: order.number }),
      // order-confirmation.pl.html for Polish, else order-confirmation.html
      template: 'order-confirmation',
      // ...
      attachments: [
        // Inline: the layout's <img> references it by its cid
        { cid: 'logo@example.com', path: LOGO },
        { filename: t('invoiceFile', { number: order.number }), content: this.invoicePdf.render(order, customer) },
      ],
    };
  }
}
```

Konteksnya tidak berubah: nilai yang sama mengisi kedua template. `Key` adalah `keyof Translations['mail']['orderConfirmation']`, sehingga kunci yang salah ketik menjadi error kompilasi. Harga diformat sesuai locale: `$25.98` dalam bahasa Inggris, `25,98 USD` dalam bahasa Polandia. Nama berkas faktur berasal dari katalog: `invoice-1001.pdf` atau `faktura-1001.pdf`.

> warning **Peringatan** Teruskan locale secara eksplisit. `I18nService` akan kembali ke locale milik request saat ini, padahal email sering kali dikirim di luar request penerima: dari outbox handler, seperti di sini, atau dari request yang dibuat oleh orang lain, seperti admin. Locale milik request tersebut adalah locale yang salah.

Outbox handler meneruskan locale pelanggan saat mengirim:

```typescript
@@filename(notifications/order-mails.handler)
await this.mailer.send(OrderConfirmationMail, {
  to: { name: customer.name, address: customer.email },
  data: { order, customer },
  locale: customer.locale,
  // ...
});
```

Subjek atau nama penerima berbahasa Polandia tidak dapat langsung dimasukkan ke header email apa adanya: header hanya mendukung ASCII. Mailer mengodekan teks header non-ASCII sebagai encoded-word RFC 2047, seperti `=?UTF-8?Q?Twoje_zam=C3=B3wienie_=231001?=`, dan isinya sebagai quoted-printable, sehingga setiap server meneruskan pesan tanpa perubahan dan klien email menampilkan `Twoje zamówienie #1001`.

Pratinjau mengambil bahasa dari query string, sehingga kedua versi dapat diperiksa di browser:

```typescript
@@filename(notifications/mail-preview.controller)
/** Renders the mail with sample data, without sending it: GET /dev/mail/order-confirmation?locale=pl */
@Get('order-confirmation')
@Header('content-type', 'text/html; charset=utf-8')
async orderConfirmation(@Query('locale') locale = 'en') {
  const message = await this.mailer.render(OrderConfirmationMail, { data: SAMPLE, locale });
  // ...
}
```

#### Menggunakan template engine lain

`FileTemplateEngine` mengimplementasikan `MailTemplateEngine`, sebuah abstract class dengan satu method: `render()` menerima nama template, konteks, dan locale, lalu mengembalikan HTML, atau objek dengan `html` dan `text`, atau promise dari keduanya. Perluas class ini untuk merender dengan Handlebars, EJS, atau yang lainnya. Sebuah engine untuk template Handlebars dalam berkas `.hbs`:

```typescript
@@filename(mail/handlebars-template.engine)
import { MailTemplateEngine, MailTemplateError, type MailTemplateRenderOptions } from '@nestjs/mail';
import Handlebars from 'handlebars';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const TEMPLATES = join(import.meta.dirname, 'templates');

/** Renders order-confirmation.pl.hbs, else order-confirmation.hbs, with Handlebars. */
export class HandlebarsTemplateEngine extends MailTemplateEngine {
  private readonly templates = new Map<string, ReturnType<typeof Handlebars.compile> | undefined>();

  async render(name: string, context: object, { locale }: MailTemplateRenderOptions) {
    // Only a language code goes into a file name, never whatever the locale holds
    const localized = locale && /^[a-z]{2}$/.test(locale) ? [`${name}.${locale}.hbs`] : [];
    for (const file of [...localized, `${name}.hbs`]) {
      const template = await this.load(file);
      if (template) {
        return template(context);
      }
    }
    throw new MailTemplateError(`No template "${name}" in ${TEMPLATES}`, { template: name });
  }

  private async load(file: string) {
    if (!this.templates.has(file)) {
      const source = await readFile(join(TEMPLATES, file), 'utf8').catch(() => undefined);
      // compat: plain paths fall back to outer contexts, as in FileTemplateEngine
      this.templates.set(file, source === undefined ? undefined : Handlebars.compile(source, { compat: true }));
    }
    return this.templates.get(file);
  }
}
```

Teruskan sebagai `templates` menggantikan `FileTemplateEngine`: berupa instance, atau class yang diinstansiasi oleh Nest sehingga dapat menyuntikkan konfigurasi atau provider lain. Sama seperti transport, sebuah class diletakkan di tingkat teratas `forRootAsync()`, di sebelah `useFactory`, dan factory mengembalikan instance.

Mailer mengirim HTML apa adanya seperti yang dikembalikan engine, sehingga escaping menjadi tugas engine: Handlebars melakukan escape pada nilai kurung kurawal ganda, seperti yang dilakukan `FileTemplateEngine`. `compat: true` membuat nama di dalam `#each` merujuk kembali ke konteks luar, sehingga template dalam tutorial ini dirender dengan Handlebars apa adanya. Handlebars tidak mengetahui folder `partials/` dan layout: daftarkan partial dengan `Handlebars.registerPartial()`, dan render layout di sekitar email sendiri. Untuk [MJML](https://mjml.io), konversi MJML yang telah dirender dengan `mjml2html()` sebelum mengembalikan HTML. Lemparkan `MailTemplateError` untuk template yang hilang atau rusak: error ini bersifat permanen, sehingga outbox memindahkan email ke dead-letter alih-alih mencobanya kembali.

#### Menulis transport Anda sendiri

Untuk provider yang transport-nya belum disediakan oleh package ini, perluas `MailTransport`. Method `send()` menerima pesan yang telah selesai dan melakukan resolve setelah provider menerimanya. Sebuah transport untuk Mailgun, yang endpoint `messages.mime`-nya menerima pesan sebagai MIME, seperti cara `SesTransport` mengirimkannya ke SES:

```typescript
@@filename(mail/mailgun.transport)
import {
  MailProviderError,
  MailTransport,
  type MailMessage,
  type MailTransportResult,
  type MailTransportSendOptions,
} from '@nestjs/mail';

export interface MailgunTransportOptions {
  domain: string;
  apiKey: string;
  /** `https://api.eu.mailgun.net` for a domain in the EU region. */
  baseUrl?: string;
}

/** Sends the finished MIME message through Mailgun's `messages.mime` endpoint. */
export class MailgunTransport extends MailTransport {
  readonly #apiKey: string;
  private readonly url: string;

  constructor({ domain, apiKey, baseUrl = 'https://api.mailgun.net' }: MailgunTransportOptions) {
    super();
    this.#apiKey = apiKey;
    this.url = `${baseUrl}/v3/${encodeURIComponent(domain)}/messages.mime`;
  }

  async send(message: MailMessage, { signal }: MailTransportSendOptions): Promise<MailTransportResult> {
    const form = new FormData();
    // The envelope names every recipient; the MIME message leaves Bcc out
    form.append('to', message.envelope.to.join(','));
    form.append('message', new Blob([new Uint8Array(message.toMime())]), 'message.eml');

    // An abort rejects with signal.reason; a network error is transient, so the mailer retries it
    const response = await fetch(this.url, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`api:${this.#apiKey}`).toString('base64')}` },
      body: form,
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });

    if (!response.ok) {
      const retryAfter = Number(response.headers.get('retry-after'));
      // Permanent for 4xx except 408, 409 and 429: those and 5xx are retried
      throw new MailProviderError({
        provider: 'mailgun',
        status: response.status,
        detail: await response.text(),
        ...(retryAfter > 0 && { retryAfterMs: retryAfter * 1_000 }),
      });
    }

    const { id } = (await response.json()) as { id?: string };
    return { accepted: message.envelope.to, providerMessageId: id };
  }
}
```

Teruskan sebuah instance sebagai `transport`, sama seperti transport bawaan. `send(message, options)` menerima:

- **`message`.** Sebuah `MailMessage`, telah divalidasi dan dibekukan: `from`, `to`, `cc`, `bcc`, `replyTo`, `subject`, `html`, `text`, `attachments`, `headers`, dan `messageId`. `envelope` berisi SMTP envelope, dengan setiap penerima muncul sekali termasuk Bcc, dan `toMime()` mengembalikan pesan sebagai MIME tanpa header Bcc. Ini adalah objek yang sama pada setiap percobaan.
- **`signal`.** Membatalkan proses ketika pemanggil membatalkan pengiriman, seperti outbox relay saat handler melewati batas waktunya. Hentikan request, dan reject dengan `signal.reason`; mailer tidak mencoba kembali pembatalan.
- **`idempotencyKey`.** Kunci milik pemanggil, sama pada setiap percobaan dan setiap pengiriman ulang. Kirimkan ke provider yang melakukan deduplikasi request, seperti yang dilakukan `ResendTransport`; `Message-ID` sudah diturunkan darinya.
- **`attempt`.** 1 untuk percobaan pertama, 2 untuk percobaan ulang pertama.

Method ini melakukan resolve ke `accepted`, penerima envelope yang diterima provider (semuanya jika dikosongkan), `providerMessageId`, dan `response`, yang kemudian menjadi hasil resolve dari `send()` milik mailer.

Apa yang dilemparkan menentukan apakah mailer akan mencoba kembali. Lemparkan `MailError` yang properti `permanent`-nya menyatakan apakah pengiriman ulang pesan yang sama dapat berhasil: `MailProviderError` untuk penolakan API HTTP, yang bersifat permanen untuk status 4xx selain 408, 409, dan 429 kecuali Anda meneruskan `permanent` sendiri, serta `MailConnectionError` dan `MailTimeoutError` untuk request yang gagal atau lambat. Error lain apa pun dianggap sementara (transient), kecuali memiliki `permanent: true` atau `status` 4xx, sehingga error jaringan dari `fetch` akan dicoba kembali. Error dengan `retryAfterMs` membuat mailer menunggu setidaknya selama itu sebelum percobaan berikutnya, hingga batas `maxDelay`.

Transport yang mempertahankan koneksi atau klien mengimplementasikan `close()`, yang dijalankan saat aplikasi dimatikan, setelah pengiriman yang sedang berlangsung selesai.

#### Coba sekarang

Terapkan migrasi, yang juga menambahkan dua pelanggan dan empat produk:

```bash
$ export DATABASE_URL=postgres://localhost:5432/store
$ npx drizzle-kit migrate
```

Jalankan aplikasi dengan nilai default: file transport, dan relay aktif. Buat pesanan untuk Ada:

```bash
$ curl -X POST localhost:3000/orders \
    -H 'Content-Type: application/json' \
    -d '{"customerId":"ada","items":[{"productId":"salmon-kibble-2kg","quantity":2},{"productId":"feather-wand","quantity":1}]}'
{"id":"fd2bfc1c-db5c-455c-8876-bf7331a1029c","number":1001,"customerId":"ada","items":[{"productId":"salmon-kibble-2kg","name":"Salmon kibble, 2 kg","quantity":2,"price":2499},{"productId":"feather-wand","name":"Feather wand toy","quantity":1,"price":799}],"total":5797,"placedAt":"2026-09-25T10:59:00.173Z"}
```

Response kembali sebelum email apa pun dikirim. Sesaat kemudian, handler milik relay me-render email dan file transport menuliskannya:

```bash
[Nest] 37252  - 09/25/2026, 12:59:00 PM     LOG [FileMailTransport] "Your order #1001" to ada@example.com written to var/mail/2026-09-25T10-59-00-199Z--LtIZd5B_AiZek3-x8nOt88YfUYjgkZi-42ff80.eml
```

File tersebut adalah pesan persis seperti yang akan dikirimkan SMTP. Berikut header dan bagian teksnya:

```bash
$ head -33 var/mail/*.eml
From: Orders <orders@example.com>
To: Ada Lovelace <ada@example.com>
Subject: Your order #1001
Date: Fri, 25 Sep 2026 10:59:00 +0000
Message-ID: <-LtIZd5B_AiZek3-x8nOt88YfUYjgkZi@example.com>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="=_bTCd1MQ5LoxTNFNN0nLRwu8d"

--=_bTCd1MQ5LoxTNFNN0nLRwu8d
Content-Type: multipart/alternative; boundary="=_9HVDyVBGuLsAaijTpu4Y2_XU"

--=_9HVDyVBGuLsAaijTpu4Y2_XU
Content-Type: text/plain; charset=utf-8
Content-Transfer-Encoding: quoted-printable

Hi Ada Lovelace,

thank you for your order! We are packing it now.

Product Qty Price
Salmon kibble, 2 kg 2 $49.98
Feather wand toy 1 $7.99

Total: $57.97

View your order (https://shop.example.com/orders/fd2bfc1c-db5c-455c-8876-bf=
7331a1029c)

Your invoice is attached.

The customer care team
--=_9HVDyVBGuLsAaijTpu4Y2_XU
Content-Type: multipart/related; boundary="=_u7PgKDXrb-x3mIz35ZArIBAa"
```

Beberapa hal yang perlu diperhatikan:

- `Message-ID` diturunkan dari id pesan outbox, bukan acak. Pengiriman ulang akan membawa id yang sama.
- Bagian teks diturunkan dari HTML, dengan tautan ditulis secara lengkap.
- Body berformat quoted-printable, yang menjaga setiap baris cukup pendek untuk server email mana pun: tanda `=` di akhir baris pertama tautan menggabungkannya dengan baris berikutnya.

Bagian HTML, logo, dan faktur menyusul:

```bash
$ grep -E '^Content-(Type|Disposition|ID):' var/mail/*.eml | tail -5
Content-Type: image/png; name="logo.png"
Content-Disposition: inline; filename="logo.png"
Content-ID: <logo@example.com>
Content-Type: application/pdf; name="invoice-1001.pdf"
Content-Disposition: attachment; filename="invoice-1001.pdf"
```

Buka file tersebut di klien email untuk melihat email yang telah di-render. Untuk mengerjakan template, buka pratinjau di browser sebagai gantinya. Response berupa HTML email, yaitu template di dalam layout, dengan logo disematkan langsung sebagai URL `data:` (dipersingkat di sini):

```bash
$ curl localhost:3000/dev/mail/order-confirmation
```

```html
<!DOCTYPE html>
<html>
<body>
<p><img src="data:image/png;base64,…" alt="Logo" width="120" height="32"></p>
<p>Hi Ada Lovelace,</p>
<p>thank you for your order! We are packing it now.</p>
<table>
  <tr><th>Product</th><th>Qty</th><th>Price</th></tr>
  <tr>
    <td>Salmon kibble, 2 kg</td>
    <td>2</td>
    <td>$49.98</td>
  </tr>
  <tr>
    <td>Feather wand toy</td>
    <td>1</td>
    <td>$7.99</td>
  </tr>
</table>
<p><strong>Total: $57.97</strong></p>
<p><a href="https://shop.example.com/orders/00000000-0000-4000-8000-000000000000">View your order</a></p>
<p>Your invoice is attached.</p>

<p>The customer care team</p>
</body>
</html>
```

Selanjutnya, pesan produk yang tidak ada:

```bash
$ curl -X POST localhost:3000/orders \
    -H 'Content-Type: application/json' \
    -d '{"customerId":"ada","items":[{"productId":"salmon-kibble-2kg","quantity":1},{"productId":"catnip-mouse","quantity":1}]}'
{"message":"Unknown product \"catnip-mouse\"","error":"Bad Request","statusCode":400}
```

Transaksi di-rollback beserta pesan `order.placed`, dan tidak ada email yang ditulis.

Terakhir, lihat [bahasa pelanggan](/application/mail#mengirim-dalam-bahasa-pelanggan) beraksi. Buat pesanan untuk Zofia, yang memilih bahasa Polandia saat mendaftar:

```bash
$ curl -X POST localhost:3000/orders \
    -H 'Content-Type: application/json' \
    -d '{"customerId":"zofia","items":[{"productId":"feather-wand","quantity":1}]}'
{"id":"7fa5ce1f-9ef3-49b0-8de9-a2d98056c299","number":1002,"customerId":"zofia","items":[{"productId":"feather-wand","name":"Feather wand toy","quantity":1,"price":799}],"total":799,"placedAt":"2026-09-25T10:59:00.424Z"}
```

```bash
[Nest] 37252  - 09/25/2026, 12:59:00 PM     LOG [FileMailTransport] "Twoje zamówienie #1002" to zofia@example.com written to var/mail/2026-09-25T10-59-00-453Z-GnMdyKUxVa0FRBJ6wZ2k5snIWsdQmwC2-697a51.eml
```

Body berasal dari `order-confirmation.pl.html`. Subjek bahasa Polandia dan nama Zofia masuk ke file sebagai encoded-word, dan fakturnya adalah `faktura-1002.pdf`:

```bash
$ head -3 var/mail/2026-09-25T10-59-00-453Z-GnMdyKUxVa0FRBJ6wZ2k5snIWsdQmwC2-697a51.eml
From: Orders <orders@example.com>
To: =?UTF-8?Q?Zofia_W=C3=B3jcik?= <zofia@example.com>
Subject: =?UTF-8?Q?Twoje_zam=C3=B3wienie_=231002?=
```

#### Pengujian

Ganti transport dengan `InMemoryMailTransport`. Transport ini menyimpan setiap email yang diterimanya, dan memiliki helper untuk menemukan serta membacanya:

```typescript
@@filename(test/order-confirmation.e2e-spec)
import { PGlite } from '@electric-sql/pglite';
import { getDrizzleToken } from '@nestjs/drizzle';
import { InMemoryMailTransport, MailSmtpError, MailTransport } from '@nestjs/mail';
import { OutboxDeadLetters, OutboxRelay } from '@nestjs/outbox';
import { Test, type TestingModule } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { OrderConfirmationMail } from '../src/notifications/order-confirmation.mail.js';
import { OrdersService } from '../src/orders/orders.service.js';

describe('Order confirmation mail', () => {
  const client = new PGlite(); // PostgreSQL in-process
  const mailbox = new InMemoryMailTransport();
  let moduleRef: TestingModule;
  let orders: OrdersService;
  let relay: OutboxRelay;

  beforeAll(async () => {
    const db = drizzle({ client });
    // Your migrations: the tables, and the seeded customers and products. The outbox's store
    // creates its own schema in init().
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    process.env.OUTBOX_RELAY = 'off'; // no poll loop: the test drives the relay
    moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(db) // the outbox's store runs on it too
      .overrideProvider(MailTransport)
      .useValue(mailbox)
      .compile();
    await moduleRef.init();
    orders = moduleRef.get(OrdersService);
    relay = moduleRef.get(OutboxRelay);
  });

  afterAll(async () => {
    await moduleRef.close();
    await client.close();
  });

  beforeEach(() => mailbox.clear());

  it('confirms the order with the invoice and a link to it', async () => {
    const order = await orders.placeOrder({ customerId: 'ada', items: [{ productId: 'salmon-kibble-2kg', quantity: 1 }] });
    mailbox.assertNotSent(); // nothing until the relay publishes the committed order

    await relay.runOnce();

    const mail = mailbox.assertSent({ to: 'ada@example.com', mail: OrderConfirmationMail });
    expect(mail.subject).toBe(`Your order #${order.number}`);
    expect(mail.attachment(`invoice-${order.number}.pdf`).contentType).toBe('application/pdf');
    expect(mail.link('/orders/').pathname).toBe(`/orders/${order.id}`);
  });

  it('dead-letters a confirmation the mail server refuses', async () => {
    mailbox.failNext(new MailSmtpError('RCPT TO', { code: 550, text: 'User unknown' }));
    await orders.placeOrder({ customerId: 'ada', items: [{ productId: 'salmon-kibble-2kg', quantity: 1 }] });

    await relay.runOnce();

    mailbox.assertNotSent();
    const [deadLetter] = await moduleRef.get(OutboxDeadLetters).list();
    expect(deadLetter).toMatchObject({ topic: 'order.placed', reason: 'rejected' });
  });
});
```

- **Semuanya selain jaringan bersifat nyata.** Class email me-render template-nya beserta katalog dan provider faktur, outbox dan inbox-nya berjalan, dan pesan dibangun sepenuhnya, termasuk header dan lampiran. Hanya pengirimannya yang diganti.
- **Database-nya adalah PostgreSQL, in-process.** PGlite (`@electric-sql/pglite`, sebuah dev dependency) menjalankan migrasi Anda yang sebenarnya, dan pengujian meng-override database yang didaftarkan `DrizzleModule` (token-nya berasal dari `getDrizzleToken()`) dengan database tersebut, sehingga repository dan store outbox menggunakannya. Tidak ada server yang perlu dijalankan, dan setiap file pengujian mendapatkan database baru.
- **`assertSent()`** mengembalikan email terbaru yang cocok, berdasarkan penerima (`to` mencocokkan to, cc, dan bcc), `subject`, class email atau `template`, atau sebuah predikat. Ketika tidak ada yang cocok, method ini melempar error yang mencantumkan apa saja yang telah dikirim. `assertNotSent()`, `filter()`, `find()`, dan `mails` menangani sisanya. Helper tersebut melempar error biasa, sehingga dapat bekerja dengan test runner apa pun.
- **`link()`** mengembalikan tautan pertama dalam email yang berisi sebuah string atau cocok dengan ekspresi reguler, sebagai sebuah `URL`. Untuk reset kata sandi atau tautan ajaib (magic link), hanya itu keseluruhan pengujiannya: kirim email, lalu panggil `mail.link('/reset-password').searchParams.get('token')` dan ikuti tautan tersebut. Entitas akan di-decode, sehingga `&amp;` yang ditulis oleh proses escaping dalam query string kembali menjadi `&`.
- **`calendar`** adalah undangan yang dibawa oleh email, dengan `content`, `method`, dan `filename`: `expect(mail.calendar?.method).toBe('REQUEST')`, atau pemeriksaan bahwa `content`-nya memiliki `UID` acara tersebut.
- **`failNext()`** membuat pengiriman berikutnya melempar error, di sini berupa error SMTP permanen, untuk menguji jalur error.
- **`raw`** adalah pesan dalam bentuk MIME, dan `mailer.render()` me-render class email atau template secara terpisah, untuk unit test dari sebuah template.

#### Daftar periksa produksi

- Konfigurasi SPF, DKIM, dan DMARC untuk domain pengirim. Provider HTTP menandatangani dengan DKIM setelah domain diverifikasi pada layanan mereka; dengan SMTP, tandatangani menggunakan opsi `dkim` atau di relay.
- Pertahankan STARTTLS sebagai wajib, dan verifikasi sertifikat tetap aktif. Untuk relay dengan CA privat, teruskan `tls.ca` alih-alih mematikan verifikasi.
- Simpan kredensial di environment atau secret store. Transport menyimpannya dalam field privat, dan pesan error tidak pernah memuatnya.
- Kirim email transaksional setelah commit, melalui outbox, dengan `retry: false` di dalam handler dan kebijakan retry outbox yang disesuaikan dengan berapa lama provider Anda dapat mengalami gangguan.
- Teruskan `idempotencyKey` untuk setiap email yang dikirim dari handler yang dapat berjalan dua kali.
- Ubah error email permanen menjadi dead letter, dan berikan peringatan pada event outbox `dead-lettered`. Alamat yang ditolak biasanya menandakan kesalahan ketik saat pendaftaran, atau kotak surat yang sudah tidak ada.
- Pantau `MailEvents`, atau saluran diagnostik `nestjs:mail:sent` dan `nestjs:mail:failed`, untuk kegagalan pengiriman dan pengiriman yang lambat.
- Kirim melalui `SmtpTransport` atau transport provider HTTP di produksi. `FileMailTransport` menulis ke disk lokal, yang akan hilang ketika container dimulai ulang atau diganti, dan `LogMailTransport` hanya mencatat log: keduanya untuk pengembangan, dan `InMemoryMailTransport` untuk pengujian. Module akan memperingatkan saat startup ketika salah satunya berjalan dengan `NODE_ENV=production`.
- Simpan pesan outbox di database aplikasi, melalui `PostgresOutboxStore` atau store terdaftar lainnya, sehingga email yang diantrekan di-commit bersama pesanannya dan bertahan saat restart. Tanpa store, outbox menolak untuk berjalan dengan `NODE_ENV=production`, begitu pula store ketika migrasinya belum diterapkan: terapkan migrasi tersebut saat deploy, seperti yang ditunjukkan oleh [tutorial outbox](/reliability/outbox#simpan-pesan-di-basis-data-anda).
- Sertakan template ke `dist` menggunakan assets milik CLI, dan biarkan cache template aktif di produksi, yang merupakan nilai default: `cache: false` akan membaca ulang file untuk setiap email.
- Jangan daftarkan route khusus pengembangan, seperti pratinjau, di produksi.
- Gunakan `app.enableShutdownHooks()`, agar proses deploy menunggu email yang sedang dikirim dan menutup koneksi SMTP.

#### Referensi

##### Opsi module

`MailModule.forRoot()` menerima opsi berikut, dan factory `forRootAsync()` mengembalikannya. Dengan `useClass` atau `useExisting` sebagai pengganti `useFactory`, class mengimplementasikan `MailOptionsFactory`, yang method `createMailOptions()`-nya mengembalikan opsi tersebut. `transport`, `templates`, `imports`, dan `isGlobal` juga berada di samping `useFactory`, `useClass`, atau `useExisting` di dalam `forRootAsync()`. Opsi yang telah di-resolve disediakan di bawah token `MAIL_MODULE_OPTIONS`.

| Opsi | Tipe | Default | Deskripsi |
| --- | --- | --- | --- |
| `transport` | instance atau class `MailTransport` | tidak ada (wajib) | Bagaimana email dikirim keluar dari aplikasi. Sebuah class diinstansiasi oleh Nest, sehingga dapat menyuntikkan konfigurasi. Lihat [Kirim di produksi](/application/mail#mengirim-di-lingkungan-produksi). |
| `templates` | instance atau class `MailTemplateEngine` | tidak ada | Me-render email yang menyebutkan `template`: `FileTemplateEngine`, atau [milik Anda sendiri](/application/mail#menggunakan-template-engine-lain). Sebuah class diinstansiasi oleh Nest. Tanpanya, email dengan template akan gagal dengan `MailTemplateError`. |
| `from` | alamat | tidak ada | Pengirim default. Pesan tanpa pengirim akan gagal dengan `MailMessageError`. |
| `replyTo` | alamat atau array | tidak ada | Reply-To default. |
| `headers` | `Record<string, string>` | tidak ada | Ditambahkan ke setiap pesan. Header milik pesan sendiri akan diprioritaskan. |
| `retry` | number, `false`, atau opsi retry | 3 percobaan | Jumlah percobaan per pengiriman, dengan backoff dari `1s` yang berlipat ganda hingga `30s`, full jitter. `false` melakukan satu percobaan. Lihat [Kirim setelah pesanan di-commit](/application/mail#kirim-setelah-pesanan-di-commit). |
| `imports` | module | tidak ada | Module yang export-nya disuntikkan oleh class transport atau template engine. |
| `isGlobal` | `boolean` | `true` | Mendaftarkan `Mailer`, `MailEvents`, `MailTransport`, dan `MailTemplateEngine` secara global. |

Opsi retry terdiri dari `attempts` (total, termasuk percobaan pertama), `backoff` (objek dengan `delay`, `factor`, `maxDelay`, dan `jitter`, atau fungsi berdasarkan percobaan), dan `retryIf` (hanya dapat mempersempit error sementara mana yang dicoba ulang). Ketika provider HTTP merespons dengan header `Retry-After`, biasanya pada 429 atau 503, error menyimpannya sebagai `retryAfterMs`, dan mailer menunggu setidaknya selama itu sebelum percobaan berikutnya, hingga `maxDelay` (`30s` dengan fungsi backoff). `signal` tetap mengakhiri waktu tunggu. Balasan SMTP tidak memiliki `Retry-After`, dan handler outbox dengan `retry: false` menyerahkan waktu tunggu kepada backoff outbox.

##### Template engine

`FileTemplateEngine` menerima:

| Opsi | Tipe | Default | Deskripsi |
| --- | --- | --- | --- |
| `dir` | `string` | tidak ada (wajib) | Direktori tempat template disimpan, dengan partial di dalam folder `partials/`. Path relatif diselesaikan terhadap direktori kerja. |
| `layout` | `string` | tidak ada | Template yang membungkus HTML setiap email, menempatkannya dengan tiga kurung kurawal di sekitar `body`. Versi `.txt`, jika ada, membungkus teksnya. |
| `cache` | `boolean` | `true` | Menyimpan template yang telah dikompilasi, beserta daftar berkas yang tersedia, di memori. `false` membaca berkas untuk setiap email agar perubahan dapat langsung terlihat saat pengembangan. |

`template: 'order-confirmation'` dengan locale `pt-BR` me-render berkas pertama yang ditemukan dari `order-confirmation.pt-BR.html`, `order-confirmation.pt.html`, dan `order-confirmation.html`, serta berkas pertama dengan nama yang sama berekstensi `.txt` sebagai bagian teks jika ada. Nama template terdiri dari huruf, angka, `-`, dan `_`, di dalam folder yang dipisahkan oleh `/`. Nama lain, dan locale yang bukan tag bahasa, akan gagal dengan `MailTemplateError`, sehingga keduanya tidak dapat mengakses berkas di luar `dir`.

##### Sintaks template

Sintaksnya merupakan subset dari Handlebars:

<table>
  <tr>
    <th>Sintaks</th>
    <th>Hasil render</th>
  </tr>
  <tr>
    <td><code>{{ '{' }}{{ '{' }} customer.name {{ '}' }}{{ '}' }}</code></td>
    <td>Nilai tersebut, di-escape untuk HTML. Path menggunakan tanda titik, dan <code>items.0</code> adalah item pertama array. Nilai yang tidak ada tidak menghasilkan apa pun. Di dalam template <code>.txt</code>, nilai ditampilkan apa adanya.</td>
  </tr>
  <tr>
    <td><code>{{ '{' }}{{ '{' }}{{ '{' }} body {{ '}' }}{{ '}' }}{{ '}' }}</code></td>
    <td>Nilai apa adanya, untuk HTML yang Anda hasilkan sendiri. HTML yang dibuat dengan tag <code>html</code> juga disisipkan apa adanya di antara kurung kurawal ganda.</td>
  </tr>
  <tr>
    <td><code>{{ '{' }}{{ '{' }}#if paid{{ '}' }}{{ '}' }} … {{ '{' }}{{ '{' }}else{{ '}' }}{{ '}' }} … {{ '{' }}{{ '{' }}/if{{ '}' }}{{ '}' }}</code></td>
    <td>Bagian pertama jika nilainya bernilai truthy, atau bagian <code>else</code> yang bersifat opsional. <code>false</code>, <code>0</code>, string kosong, daftar kosong, dan nilai yang tidak ada bersifat falsy. <code>{{ '{' }}{{ '{' }}else if pending{{ '}' }}{{ '}' }}</code> merangkai kondisi lainnya.</td>
  </tr>
  <tr>
    <td><code>{{ '{' }}{{ '{' }}#unless paid{{ '}' }}{{ '}' }} … {{ '{' }}{{ '{' }}/unless{{ '}' }}{{ '}' }}</code></td>
    <td>Kebalikan dari <code>#if</code>, dengan bagian <code>else</code> opsional.</td>
  </tr>
  <tr>
    <td><code>{{ '{' }}{{ '{' }}#each items{{ '}' }}{{ '}' }} … {{ '{' }}{{ '{' }}else{{ '}' }}{{ '}' }} … {{ '{' }}{{ '{' }}/each{{ '}' }}{{ '}' }}</code></td>
    <td>Bagian pertama sekali untuk setiap item dalam daftar, atau setiap nilai pada objek; bagian <code>else</code> untuk daftar yang kosong atau tidak ada.</td>
  </tr>
  <tr>
    <td><code>this, &#64;index, &#64;first, &#64;last, &#64;key</code></td>
    <td>Di dalam <code>#each</code>: item itu sendiri, posisinya mulai dari 0, apakah merupakan item pertama atau terakhir, dan key dari objek. Nama yang tidak dimiliki item akan dicari di konteks luar.</td>
  </tr>
  <tr>
    <td><code>../number, &#64;root.shop</code></td>
    <td>Konteks di luar <code>#each</code> saat ini, dan konteks template.</td>
  </tr>
  <tr>
    <td><code>{{ '{' }}{{ '{' }}> signature{{ '}' }}{{ '}' }}</code></td>
    <td>Partial <code>partials/signature.html</code> (<code>.txt</code> pada template teks), dalam locale email tersebut, dengan konteks tempat partial itu disertakan.</td>
  </tr>
  <tr>
    <td><code>{{ '{' }}{{ '{' }}! note {{ '}' }}{{ '}' }}, {{ '{' }}{{ '{' }}!-- note --{{ '}' }}{{ '}' }}</code></td>
    <td>Komentar, dihilangkan dari output. Bentuk kedua boleh berisi kurung kurawal ganda.</td>
  </tr>
  <tr>
    <td><code>\{{ '{' }}{{ '{' }}</code></td>
    <td>Kurung kurawal ganda literal.</td>
  </tr>
</table>

Tidak ada helper maupun ekspresi. Nilai dibaca dari property milik konteks sendiri, tidak pernah dari prototype, dan fungsi tidak dipanggil. Hal lain apa pun di antara kurung kurawal ganda, blok yang tidak pernah ditutup, serta nilai berkurung kurawal ganda di dalam tag namun di luar nilai atribut yang dikutip akan gagal dengan `MailTemplateError`, yang memiliki `file`, `line`, dan `column`. Pemeriksaan tersebut berjalan dengan partial yang sudah disisipkan, dan template HTML yang dibungkus dalam layout akan gagal jika berakhir di dalam tag, komentar, atau elemen teks mentah seperti `<style>`.

##### Opsi pengiriman

`mailer.send(MailClass, options)` dan `mailer.send(message)` menerima:

| Opsi | Deskripsi |
| --- | --- |
| `to`, `cc`, `bcc` | Satu alamat atau array. Alamat dapat berupa string yang memuat tepat satu alamat, atau objek dengan `name` dan `address`. `bcc` hanya dimasukkan ke dalam SMTP envelope. |
| `data` | Data milik mail class, yang tipe datanya diturunkan dari method `render()` miliknya. |
| `locale` | Diteruskan ke `render()` di dalam konteks render, dan ke template engine, yang akan memilih template yang sesuai. Lihat [Kirim dalam bahasa pelanggan](/application/mail#mengirim-dalam-bahasa-pelanggan). |
| `from`, `replyTo` | Menimpa nilai default milik module. |
| `subject`, `html`, `text` | Isi pesan, untuk pesan yang ditulis secara inline. `text` diturunkan dari `html` apabila tidak disertakan. |
| `template`, `context` | Template yang digunakan untuk me-render isi pesan, beserta nilai yang dibacanya, sebagai pengganti `html` dan `text`. Method `render()` pada mail class mengembalikannya dengan cara yang sama. |
| `attachments` | Masing-masing memiliki `filename`, `content` (`Buffer`, string, atau stream) atau `path` lokal, serta `contentType` dan `cid` yang bersifat opsional. Lihat [Lampirkan faktur dan pratinjau email](/application/mail#lampirkan-faktur-dan-pratinjau-email). |
| `calendar` | Undangan kalender: `content` (objek iCalendar), serta `method` dan `filename` yang bersifat opsional. Lihat [Kirim undangan kalender](/application/mail#kirim-undangan-kalender). |
| `headers` | Header kustom, seperti `List-Unsubscribe`. |
| `retry` | Menimpa konfigurasi `retry` milik module untuk pengiriman ini. |
| `signal` | `AbortSignal` yang menghentikan pengiriman dan jeda tunggu di antara percobaan ulang. |
| `idempotencyKey` | Mengidentifikasi email di berbagai pengiriman ulang. `Message-ID` diturunkan dari nilai ini. |

`mailer.render(MailClass, options)` dan `mailer.render(message)` menerima parameter yang sama tanpa opsi pengiriman, dan mengembalikan `MailMessage` yang mencatat `template` dan `locale` miliknya. `send()` mengembalikan `messageId`, `providerMessageId` (jika provider menyediakannya), `accepted` (penerima envelope yang diterima), `response` (balasan SMTP terakhir), dan `attempts`.

##### Transport

| Transport | Opsi | Idempotency key |
| --- | --- | --- |
| `SmtpTransport` | `url` atau `host`, `port`, `secure`, `startTls` (`required`, `opportunistic`, atau `never`; `required` secara default, `opportunistic` untuk localhost), `auth` (`user` dengan `pass` atau `accessToken`), `authMethod` (`PLAIN`, `LOGIN`, atau `XOAUTH2`), `name`, `tls`, `pool`, `timeouts`, `dkim` (`domainName`, `keySelector`, `privateKey`, `headers`) | hanya `Message-ID` turunan |
| `ResendTransport` | `apiKey`, `baseUrl`, `timeout`, `fetch` | `Idempotency-Key`, 24 jam |
| `PostmarkTransport` | `serverToken`, `messageStream` (default `outbound`), `baseUrl`, `timeout`, `fetch` | tidak ada |
| `SendGridTransport` | `apiKey`, `baseUrl`, `timeout`, `fetch` | tidak ada |
| `SesTransport` | `region`, `credentials`, `configurationSetName`, `endpoint`, `timeout`, `fetch` | tidak ada |
| `FileMailTransport` | `directory`, `log` | hanya pengembangan |
| `LogMailTransport` | `body`, `logger` | hanya pengembangan |
| `InMemoryMailTransport` | tidak ada | hanya pengujian, lihat [Pengujian](/application/mail#pengujian) |

`InMemoryMailTransport.mails` mencantumkan setiap email yang diterima, dimulai dari yang paling lama, sebagai `SentMail`, yang juga dikembalikan oleh `filter()`, `find()`, dan `assertSent()`. Sebuah `SentMail` memiliki `messageId`, `from`, `to`, `cc`, `bcc`, `subject`, `html`, `text`, `attachments`, `calendar`, `headers`, `mail` (mail class-nya), `template`, dan `locale` dari pesan tersebut, ditambah `sentAt` (waktu transport menerimanya), `raw` (sumber MIME), `links` (semua tautan, dari HTML, diikuti tautan yang hanya ada di bagian teks), `link()`, `attachment()`, dan `message`, yaitu `MailMessage` itu sendiri. `clear()` menghapus semuanya.

Dengan `pool: true`, `SmtpTransport` menyimpan hingga 5 koneksi, mengirim hingga 100 pesan per koneksi, dan menutup koneksi setelah idle selama 30 detik; sebuah objek dengan `maxConnections`, `maxMessages`, dan `idleTimeout` sebagai `pool` akan mengubah batas tersebut. Timeout default-nya adalah `30s` untuk koneksi, `30s` untuk greeting, `1m` per perintah, dan `5m` untuk data. Provider HTTP mengalami timeout setelah `30s` per request.

##### Event

`MailEvents.events$` memancarkan satu event untuk setiap pengiriman, setelah percobaan ulangnya selesai. Setiap event juga dipublikasikan pada channel `node:diagnostics_channel`.

| Tipe event | Channel | Kapan | Payload |
| --- | --- | --- | --- |
| `sent` | `nestjs:mail:sent` | Transport menerima pesan. | `messageId`, `mail`, `recipients`, `subject`, `transport`, `attempts`, `durationMs`, `providerMessageId` |
| `failed` | `nestjs:mail:failed` | Pengiriman gagal setelah percobaan ulang, atau `signal` miliknya dibatalkan sebelum percobaan pertama (`attempts` bernilai 0). | Field yang sama tanpa `providerMessageId`, ditambah `error` dan `permanent` |

Pesan yang gagal validasi akan melempar error sebelum event apa pun dipancarkan.

##### Error

Setiap error memperluas `MailError`, yang memiliki `permanent` (apakah mengirim ulang pesan yang sama tidak mungkin berhasil) dan `code` (kode balasan SMTP atau status HTTP provider). Mailer hanya mencoba ulang error yang tidak permanen. Lihat [Kirim setelah pesanan di-commit](/application/mail#kirim-setelah-pesanan-di-commit).

| Error | Kapan | Permanen |
| --- | --- | --- |
| `MailMessageError` | Pesan tidak valid, sebelum apa pun dikirim. `field` menyebutkan nama field-nya, `status` bernilai 400. | Ya |
| `MailConnectionError` | DNS, koneksi ditolak atau di-reset, TLS, atau sertifikat. `cause` menyimpan error socket. | Tidak, kecuali masalah konfigurasi seperti server tanpa STARTTLS ketika diwajibkan |
| `MailTimeoutError` | Suatu fase melewati batas timeout-nya. Memiliki `phase` dan `timeoutMs`. | Tidak |
| `MailSmtpError` | Balasan error SMTP. Memiliki `code`, `enhancedCode`, `command`, dan `response`. | Untuk balasan 5xx |
| `MailRecipientsRejectedError` | Server menolak satu atau lebih penerima, dan tidak ada yang dikirim. `rejected` mencantumkan daftarnya. Memperluas `MailSmtpError`. | Ketika ada penolakan 5xx |
| `MailTemplateError` | Template tidak ditemukan atau tidak dapat dikompilasi, atau sebuah email menyebutkan template tanpa adanya template engine. Memiliki `template`, serta `file`, `line`, dan `column` untuk masalah pada berkas. | Ya |
| `MailProviderError` | Provider HTTP menolak request. Memiliki `code` (status HTTP), `provider`, `providerCode`, dan `retryAfterMs` apabila response memiliki `Retry-After` yang valid. | Untuk 4xx kecuali 408, 409, dan 429 |
