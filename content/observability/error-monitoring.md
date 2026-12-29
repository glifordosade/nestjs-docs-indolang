### Pemantauan error

Pemantauan error sudah termasuk dalam setiap paket [NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe'), termasuk Free, dan tidak memerlukan apa pun selain [SDK](/observability/sdk). Setelah aplikasi Anda diinstrumentasi, setiap error yang lolos dari controller, resolver, atau queue consumer akan ditangkap bersama request yang rusak, kode yang melemparnya, dan trace tempat ia berjalan. Halaman ini membahas apa saja yang ditangkap, bagaimana kemunculan error dikelompokkan menjadi defect, bagaimana Anda diberi tahu tentang defect baru, dan bagaimana sebuah error berubah menjadi perbaikan yang terverifikasi.

> info **Petunjuk** Untuk melihatnya sebelum memasang apa pun, buka [demo langsung](https://www.observe-demo.nestjs.com/dashboard 'NestJS Observe live demo'). Demo ini menampilkan error dari layanan yang sibuk, defect yang dikelompokkan, dan stack trace beserta source code, tanpa perlu mendaftar.

#### Apa yang ditangkap

Error yang merambat keluar dari controller, resolver, job, atau span dicatat secara otomatis, di seluruh transport HTTP, GraphQL, gRPC, dan `@nestjs/microservices`, serta untuk queue consumer dan eksekusi cron. Tidak ada error handler yang perlu didaftarkan dan tidak ada yang perlu dipanggil dari [exception filter](/exception-filters) Anda. Filter tetap menentukan apa yang dilihat klien, dan SDK mengamati kegagalan dalam perjalanannya ke sana, sehingga keduanya bekerja berdampingan.

Sebuah error tidak disimpan sebagai baris log yang terpisah. Setiap error _adalah_ request yang gagal itu sendiri, sehingga halaman detailnya adalah halaman milik request tersebut dengan kegagalan sebagai informasi utama: class error, pesan, stack trace, dan source code terlebih dahulu, lalu konteks request, kemudian trace waterfall dan log yang ditulis selama request tersebut. Ketika sebuah request HTTP gagal, SDK juga mencatat daftar kecil header yang diizinkan (allow-list), dan secara opsional body-nya (lihat [Menangkap request yang gagal dan lambat](/observability/sdk#menangkap-request-yang-gagal-dan-lambat)). Eksekusi job yang melempar error dicatat sebagai eksekusi yang gagal, beserta alasan kegagalan dan nomor percobaannya, di tampilan **Jobs**.

Error yang dilempar di browser juga ditangkap setelah frontend web Anda menjalankan browser SDK: error JavaScript ditampilkan pada halaman **Errors** yang sama, berdampingan dengan error backend atau secara terpisah, dengan frame-nya diselesaikan melalui source map Anda. Lihat [Frontend web](/observability/dashboard#frontend-web).

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/errors.webp" alt="Errors view" /></figure>

Tidak setiap error adalah bug. Exception yang sengaja dilempar kode Anda, seperti `NotFoundException` atau validasi yang gagal, tetap muncul di tampilan **Errors**, karena tetap merupakan request yang gagal, tetapi tidak dihitung sebagai defect baru untuk alerting. Hanya kegagalan yang tidak tertangani yang dihitung: error yang request-nya dijawab dengan 5xx, atau yang gagal pada titik masuk tanpa status HTTP sama sekali, seperti RPC handler atau pesan gateway.

#### Konteks source

Stack trace dari produksi biasanya menunjuk ke output hasil kompilasi yang tidak sedang Anda buka. Dengan `sourceContext` aktif (default), SDK membaca baris-baris source di sekitar setiap frame in-app dari error yang ditangkap dan mengirimkannya bersama error tersebut, sehingga dashboard menampilkan kode yang gagal tepat di samping stack trace:

```typescript
@@filename(app.module)
export const { ObserveModule, ObserveInstrument } = createObserveModule({
  sourceContext: {
    linesOfContext: 5,
    maxFrames: 5,
  },
});
```

Untuk melihat TypeScript Anda alih-alih JavaScript hasil kompilasi, jalankan Node dengan dukungan source map (`--enable-source-maps`, atau `process.setSourceMapsEnabled(true)`), atau atur `sourceContext.sourceMaps: true` agar SDK menyelesaikan frame hasil kompilasi sendiri. Frame di dalam `node_modules` dan internal Node tidak pernah dibaca. Lihat [Konteks source error](/observability/sdk#konteks-sumber-error) untuk setiap opsi.

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/error-with-source.webp" alt="Error card with source context" /></figure>

> warning **Peringatan** Konteks source mengirimkan beberapa baris source code aplikasi Anda ke dashboard Anda dan menyimpannya bersama error tersebut. Atur `sourceContext: false` jika pengiriman source code apa pun tidak dapat diterima untuk codebase Anda.

#### Error yang ditangani

Error yang Anda tangkap (catch) dan pulihkan tidak pernah merambat, sehingga tidak pernah ditangkap secara otomatis. Bila Anda tetap ingin melihatnya, laporkan dengan `captureError()` pada `TracerService`:

```typescript
try {
  await this.billing.sync(accountId);
} catch (error) {
  await this.tracerService.captureError(error as Error, {
    accountId,
    retryable: 'true',
  });
}
```

Error tersebut dilampirkan ke trace saat ini bersama tag opsional yang dicatat bersamanya, dan mendapatkan konteks source yang sama seperti error tertangkap lainnya. Lihat [Menangkap error yang ditangani](/observability/manual-instrumentation#menangkap-error-yang-ditangani).

#### Mengelompokkan error menjadi defect

Lonjakan 3.140 `TypeError` adalah satu bug, bukan 3.140 bug. Tombol **Group into defects** di halaman Errors menyatukan kemunculan dengan class exception yang sama dan bentuk stack ternormalisasi yang sama ke dalam satu **error group**, dengan fingerprint yang dibuat di sisi server, terlepas dari bagaimana bunyi pesannya, nomor baris mana yang bergeser, atau deploy mana yang menghasilkannya.

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/defects.webp" alt="Errors grouped into defects" /></figure>

Sebuah group memuat hal-hal yang dibutuhkan untuk triage, bukan detail dari satu kemunculan tunggal:

| Field                    | Informasi yang diberikannya                                          |
| ------------------------ | -------------------------------------------------------------------- |
| Class and sample message | Apa defect tersebut, diambil dari kemunculan pertamanya              |
| Status                   | Open, Resolved, atau Ignored                                         |
| First and last seen      | Apakah baru, masih berlangsung, atau sudah tidak muncul              |
| Introduced in            | Rilis tempat kemunculan pertama berjalan, jika melaporkannya         |
| Occurrences              | Seberapa sering terjadi pada jendela waktu terpilih, bukan sepanjang waktu |
| Issue                    | [Issue](/observability/dashboard#issue) tempat ia dipromosikan, jika ada |

**Introduced in** berasal dari `serviceVersion` yang dilaporkan aplikasi Anda (semantic version atau commit hash, yang diteruskan ke [`forRoot()`](/observability/sdk)). Tanpa nilai itu, sebuah group tidak dapat mengetahui deploy mana yang membawanya.

Dua status tertutup sengaja dibuat asimetris. **Resolved** adalah klaim mengenai kode, sehingga group yang berstatus resolved akan dibuka kembali segera setelah error tersebut muncul lagi; perbaikan yang tidak bertahan akan kembali terlihat alih-alih tetap tampak hijau secara diam-diam. **Ignored** adalah keputusan terkait noise, dan akan tetap ignored.

#### Mendapatkan notifikasi

Setiap paket, termasuk Free, mendapatkan **new-error email** bawaan tanpa perlu mengatur aturan apa pun: satu email per proyek yang mencantumkan error yang belum pernah terlihat sebelumnya, paling banyak enam kali sehari. Setiap anggota dapat mematikannya untuk dirinya sendiri di **Settings → New error emails**. Paket Free juga memantau setiap aplikasi yang berjalan sepanjang waktu untuk tingkat error yang tidak biasa, dengan paling banyak satu email peringatan per akun setiap 30 hari.

Pada paket berbayar, [aturan alert](/observability/dashboard#alert) melangkah lebih jauh, dimulai dengan aturan tingkat error tidak biasa yang otomatis dimiliki setiap aplikasi:

- Aturan **new error groups** terpicu ketika sebuah defect muncul untuk pertama kalinya, untuk satu aplikasi atau seluruh proyek. Notifikasi dikirim melalui email, Slack, webhook, atau notifikasi dalam aplikasi, atau dengan membuka issue.
- Aturan **error rate** memantau persentase request yang gagal dengan error server (5xx) untuk sebuah aplikasi, atau untuk satu route dan method, terhadap ambang batas tetap atau terhadap baseline terbarunya sendiri dengan deteksi anomali.
- Aturan **job failure rate** melakukan hal yang sama untuk queue consumer dan eksekusi cron.

Proyek yang terhubung ke [channel Slack](/observability/dashboard#channel-slack-proyek) juga mendapatkan pesan di sana ketika sebuah error muncul untuk pertama kalinya, tanpa perlu menulis aturan: hingga lima error dalam satu pesan, dan paling banyak enam pesan semacam itu dalam 24 jam.

Pada tier yang lebih tinggi, [SLO](/observability/dashboard#slo) ketersediaan (persentase request yang selesai tanpa error yang tidak tertangani) mengubah error yang sama menjadi error budget dengan alert burn-rate.

#### Dari error ke perbaikan

Karena setiap error sudah membawa stack trace, baris source, trace, dan log-nya, **Copy agent prompt** di halamannya mengemas semua itu menjadi prompt mandiri untuk coding agent seperti Claude Code, Cursor, atau tool lain yang membuka repository Anda. Agent yang terhubung ke [server MCP](/observability/mcp-server) dapat melangkah lebih jauh sendiri: menampilkan daftar error group beserta rilis yang memperkenalkannya, mengambil kemunculan terbaru beserta trace id-nya, mengetahui apakah sebuah error sedang meningkat atau mereda, dan melihat pengguna mana yang terdampak.

Untuk melacak pengerjaannya, promosikan error group menjadi [issue](/observability/dashboard#issue) dalam satu klik; mempromosikan group yang sudah memiliki issue terbuka akan menautkannya alih-alih membuka issue kedua. Sebelum Anda menandainya resolved, **Did a release fix this?** pada issue memberikan jawaban dari produksi: fitur ini menilai sebuah rilis berdasarkan request-nya sendiri, pada route tempat error tersebut gagal, dibandingkan dengan seberapa sering error itu gagal di sana sebelumnya. Agent dapat menanyakan hal yang sama dengan `verify_fix` melalui [server MCP](/observability/mcp-server). Ketika Anda menandai issue sebagai resolved (secara opsional menyebutkan rilis tempat perbaikan dikirim), dashboard memantau operasi yang terdampak terhadap baseline sebelum insiden, lalu menutup issue setelah perbaikan terbukti bertahan atau membukanya kembali dengan pembacaan metrik yang mematahkannya.

Dengan proyek yang [terhubung ke GitHub](/observability/dashboard#pull-request-dan-github), jawaban yang sama akan tiba di pull request. Cantumkan alamat halaman error, atau alamat issue-nya, di deskripsi pull request. Setelah perubahan digabungkan (merged) dan di-deploy, Observe akan berkomentar di sana: **Fixed**, **Not fixed**, atau **Not enough data**. Observe memantau selama 7 hari dan berkomentar lagi jika error kembali muncul.

Setelah deploy, tampilan **Releases** membandingkan setiap `serviceVersion` dengan versi sebelumnya, termasuk tingkat error, sehingga regresi terlihat sebagai perbedaan antara dua versi alih-alih sekadar lonjakan di suatu titik pada grafik mingguan. [Penilaian (verdict)](/observability/dashboard#rilis-dan-putusannya) setiap rilis juga mencantumkan error group yang pertama kali terlihat di dalamnya, dan dengan GitHub terhubung, panel error mencantumkan pull request yang ikut dikirim pada rilis tempat error tersebut pertama kali muncul.
