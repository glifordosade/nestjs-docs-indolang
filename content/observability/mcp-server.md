### Server MCP

NestJS Observe mengekspos server [MCP](https://modelcontextprotocol.io/), sehingga client yang kompatibel dengan MCP (Claude Code, Claude Desktop, Cursor, VS Code, atau agen yang Anda buat sendiri) dapat melakukan query langsung ke proyek Anda alih-alih Anda menyalin data dashboard ke dalam prompt. Regresi dan apa yang berubah di setiap rilis, operasi yang lambat, grup error, trace, job, alert, serta aturan produksi tersedia: data yang sama seperti yang ditampilkan dashboard, dibatasi persis pada apa yang dapat Anda lihat. Dua tool dibuat untuk agen yang bekerja pada kode Anda: context pack untuk dibaca sebelum penyuntingan, dan release verdict untuk dibaca setelah deploy.

Server MCP disertakan dalam setiap paket berbayar (Pro dan di atasnya). Server ini mengikuti paket yang membayar setiap proyek: anggota dengan akun Free yang diundang ke proyek tim berbayar dapat menggunakannya pada proyek-proyek tersebut.

> info **Petunjuk** MCP adalah salah satu dari dua cara untuk memberikan telemetri kepada agen. Tombol **Copy agent prompt** (lihat [Dashboard](/observability/dashboard#menyerahkan-kegagalan-ke-agen-pemrograman)) mengemas satu halaman sebagai teks untuk satu kali tempel. MCP ditujukan bagi agen yang perlu terus mengajukan pertanyaan (mengikuti trace, memeriksa apakah error masih terjadi) tanpa Anda meneruskan setiap jawaban.

Endpoint ini menggunakan Streamable HTTP di `POST https://observe-api.nestjs.com/mcp`. Sifatnya stateless: tidak ada sesi yang perlu dibuka, tidak ada yang perlu dijaga tetap aktif, dan tidak ada penyiapan di luar request itu sendiri.

#### Menghubungkan client

Berikan URL kepada client Anda dan tidak perlu apa pun selain itu. Saat pertama kali dipanggil, server menjawab bahwa ia memerlukan kredensial dan di mana mendapatkannya. Client yang mendukung OAuth sign-in milik MCP - Claude Code, Claude Desktop dan claude.ai, Cursor, serta VS Code semuanya mendukungnya - kemudian akan membuka browser Anda di dashboard, Anda menyetujui koneksi di sana, dan client melanjutkan prosesnya, tanpa token yang perlu disalin, ditempel, atau disimpan di dalam berkas.

**Claude Code**

```bash
$ claude mcp add observe --transport http https://observe-api.nestjs.com/mcp
```

Lalu jalankan `/mcp` di dalam Claude Code, pilih `observe`, dan lakukan autentikasi; browser Anda akan membuka halaman persetujuan.

**Claude Desktop dan claude.ai**: di bawah **Settings → Connectors**, tambahkan custom connector dengan `https://observe-api.nestjs.com/mcp` sebagai URL-nya. Menghubungkannya akan membuka halaman persetujuan.

**Cursor**: tambahkan URL ke `~/.cursor/mcp.json` (setiap proyek) atau `.cursor/mcp.json` (satu proyek), dan masuk saat Cursor mencantumkan server tersebut sebagai membutuhkannya:

```json
{
  "mcpServers": {
    "observe": { "url": "https://observe-api.nestjs.com/mcp" }
  }
}
```

**VS Code (mode agen Copilot)**: di `.vscode/mcp.json` untuk satu workspace, atau `mcp.json` pengguna Anda untuk semuanya. VS Code akan meminta Anda masuk saat server pertama kali dijalankan:

```json
{
  "servers": {
    "observe": {
      "type": "http",
      "url": "https://observe-api.nestjs.com/mcp"
    }
  }
}
```

Halaman persetujuan menampilkan nama client (klaimnya sendiri, jadi setujui hanya koneksi yang baru saja Anda mulai sendiri), alamat tempat browser Anda kembali, dan akun yang sedang Anda gunakan. Satu request berlaku selama 10 menit. Menyetujui akan membuat token MCP pribadi yang dinamai sesuai client, seperti "Cursor (connected with OAuth)", dan menyerahkannya langsung kepada client; token tersebut bertindak sebagai Anda, dengan izin proyek Anda yang persis sama, dan berlaku sampai Anda mencabutnya di bawah **MCP tokens**. Tidak ada alur refresh: client yang tokennya dicabut akan menerima `401` dan meminta Anda menyetujuinya lagi.

#### Menghubungkan dengan token

Untuk apa pun yang tidak dapat membuka browser - CI, skrip, agen yang Anda buat, client tanpa OAuth sign-in milik MCP - buat token sendiri dan kirimkan di header `Authorization: Bearer <token>`.

##### Mendapatkan token

Token MCP pribadi dibuat di dashboard di bawah **MCP tokens**.

- Klik **Create token**, beri nama, dan secara opsional atur masa berlaku. Token tanpa masa berlaku tidak akan pernah kedaluwarsa, karena client MCP tidak memiliki alur refresh.
- Secret (`omcp_...`) ditampilkan **sekali saja**, dalam response saat membuatnya. Segera salin; hanya hash-nya yang disimpan, sehingga tidak dapat diambil kembali. Jika Anda kehilangannya, cabut token tersebut dan buat yang baru.
- Token bertindak **sebagai pengguna yang membuatnya**, dengan izin proyek yang persis sama. Tidak ada cakupan yang perlu diatur: jika Anda dapat melihatnya di dashboard, token dapat membacanya melalui MCP, dan jika Anda tidak dapat melihatnya, token juga tidak dapat melihatnya.

Mencabut token dari halaman yang sama akan langsung memutus aksesnya. Pengelolaan token itu sendiri sengaja hanya tersedia di dashboard: token MCP tidak dapat membuat atau mencabut token MCP, sehingga kredensial yang bocor tidak dapat memperpanjang masa berlakunya sendiri.

##### Mengonfigurasi client dengan token

Client mana pun yang menggunakan Streamable HTTP dapat terhubung dengan URL dan satu header tersebut. Perbedaan antar-client hanya terletak pada lokasi berkas konfigurasi dan nama key di dalamnya.

**Claude Code**

```bash
$ claude mcp add observe --transport http https://observe-api.nestjs.com/mcp --header "Authorization: Bearer <token>"
```

**Claude Desktop, dan client `mcpServers` lainnya**

```json
{
  "mcpServers": {
    "observe": {
      "url": "https://observe-api.nestjs.com/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

**Cursor** menggunakan struktur `mcpServers` yang sama di `~/.cursor/mcp.json` (setiap proyek) atau `.cursor/mcp.json` (satu proyek), dan mengekspansi `${{ '{' }}env:...{{ '}' }}` di dalam `url` dan `headers`, yang merupakan cara untuk menjaga agar token tidak berada di dalam berkas yang mungkin Anda commit:

```json
{
  "mcpServers": {
    "observe": {
      "url": "https://observe-api.nestjs.com/mcp",
      "headers": { "Authorization": "Bearer ${env:OBSERVE_MCP_TOKEN}" }
    }
  }
}
```

**VS Code (mode agen Copilot)** menggunakan `servers` alih-alih `mcpServers`, memerlukan `type` secara eksplisit, dan dapat meminta token sekali lalu menyimpannya dalam keadaan terenkripsi. Di `.vscode/mcp.json` untuk satu workspace, atau `mcp.json` pengguna Anda untuk semuanya:

```json
{
  "inputs": [
    {
      "type": "promptString",
      "id": "observe-token",
      "description": "NestJS Observe MCP token",
      "password": true
    }
  ],
  "servers": {
    "observe": {
      "type": "http",
      "url": "https://observe-api.nestjs.com/mcp",
      "headers": { "Authorization": "Bearer ${input:observe-token}" }
    }
  }
}
```

**Agen Anda sendiri.** Dengan SDK TypeScript resmi, endpoint-nya berupa `StreamableHTTPClientTransport` dan token diletakkan di `requestInit.headers`:

```typescript
const client = new Client({ name: 'my-agent', version: '1.0.0' });

await client.connect(
  new StreamableHTTPClientTransport(new URL('https://observe-api.nestjs.com/mcp'), {
    requestInit: {
      headers: { Authorization: `Bearer ${process.env.OBSERVE_MCP_TOKEN}` },
    },
  }),
);

const { tools } = await client.listTools();
```

Sebelum men-debug konfigurasi client, pastikan endpoint dan token berfungsi. Perintah ini mencantumkan tool yang disediakan oleh server:

```bash
$ curl -s https://observe-api.nestjs.com/mcp \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Jika Anda mendapatkan daftar tool kembali, berarti kredensial valid dan masalah apa pun yang masih terjadi ada di sisi client. **401** berarti token tidak ada, kedaluwarsa, atau dicabut, atau header tidak sesuai format. **405** berarti client mengirim `GET` atau `DELETE`; setiap request MCP ke endpoint ini harus berupa `POST`.

#### Contoh investigasi

Tool-tool ini dirancang seputar investigasi alih-alih endpoint, sehingga setiap jawaban membawa kunci yang dibutuhkan pertanyaan berikutnya. Misalkan sebuah deploy baru saja dilakukan dan ada sesuatu yang tampak tidak beres:

1. **"Apa yang mengalami regresi setelah deploy terakhir?"** - `find_regressions` membandingkan tingkat error server (5xx) dan latensi di kedua sisi setiap batas rilis (nilai `serviceVersion` Anda) serta menyebutkan rilis yang memperburuk keadaan, beserta operasi yang menurun performanya.
2. **"Tunjukkan operasi tersebut kepada saya."** - `get_operation_details` mengembalikan ringkasan latensi dan error route tersebut beserta request individual terbaru, masing-masing dengan `traceId`.
3. **"Apa yang sebenarnya dilakukan request tersebut?"** - `get_trace` menguraikan trace id menjadi waterfall: setiap eksekusi di bawahnya, lintas layanan, dengan pohon span.
4. **"Apa yang dikatakan kode saat itu terjadi?"** - `get_trace_logs` mengembalikan setiap baris log yang dipancarkan di bawah trace id yang sama, secara berurutan.

Error dan background job mengikuti pola yang sama: `list_error_groups` → `get_error_details` → `get_trace`, dan `list_jobs` → `get_job_details` → `get_trace`. Dalam setiap kasus, mulailah dengan `list_projects`, karena hampir semua tool diagnostik memerlukan `projectId`.

#### Sebelum penyuntingan, dan setelah deploy

Agen yang bekerja langsung pada kode memiliki dua momen penting untuk bertanya:

- **Sebelum menyunting**, `get_context_pack` mengembalikan ringkasan proyek yang ukurannya disesuaikan untuk konteks agen: jalur panas (hot path) beserta latensinya, dependensi yang tidak stabil, SLO, dan [aturan produksi](/observability/production-rules) yang harus dijaga oleh kode. `get_method_impact` menjelaskan seberapa besar bobot suatu method - seberapa sering dijalankan, waktu eksekusinya sendiri, tingkat error-nya, dan aplikasi mana yang menjalankannya - sebelum method tersebut diubah.
- **Setelah deploy**, `get_release_verdict` menjelaskan apa yang diubah rilis tersebut dalam perilaku kode dan apakah terjadi regresi. Ketika rilis dimaksudkan untuk memperbaiki error, `verify_fix` menjelaskan apakah error tersebut berhenti pada request milik rilis itu sendiri - bukti yang dapat dikutip sebelum `resolve_issue`. Kemudian `create_production_rule` mengunci apa yang harus terus dijaga oleh perubahan tersebut.

Server mencantumkan urutan ini dalam instruksi yang dikirimkannya saat client terhubung, sehingga agen yang terhubung akan menggunakan tool-tool ini tanpa perlu diberi tahu.

#### Tool yang tersedia

Hampir semua tool bersifat read-only; tool yang melakukan penulisan tercantum di bawah [Menyiapkan layanan](/observability/mcp-server#menyiapkan-layanan). Sebagian besar tool diagnostik berbagi cakupan yang sama: `projectId` wajib, `applicationId` opsional untuk mempersempit ke satu layanan, dan jendela tinjauan ke belakang `timeInterval` opsional (`1h`, `3h`, `12h`, `1d`, `3d`, `7d`, `30d`), dengan nilai default `1d`.

| Tool                     | Apa yang dijawabnya                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_projects`          | Setiap project yang Anda menjadi anggotanya, beserta jumlah tim dan aplikasi. Mulailah dari sini untuk mendapatkan id project.                    |
| `get_project`            | Satu project berdasarkan id, termasuk tingkat akses dan status langganan Anda.                                                                    |
| `search`                 | Pencarian teks lengkap pada project, aplikasi, aturan alert, SLO, dan issue Anda.                                                                 |
| `get_context_pack`       | Ringkasan satu project untuk dimuat sebelum mengedit kodenya, sekitar 2.500 token: route dan job tersibuk, method dengan own time terbanyak, panggilan keluar dan statement yang gagal atau lambat, SLO, route yang menjadi sepi, serta aturan produksi beserta bagaimana masing-masing bertahan selama hari terakhir. Dikembalikan sebagai JSON dan sekali lagi sebagai markdown untuk `AGENTS.md` atau `CLAUDE.md`. |
| `get_method_impact`      | Bobot satu method sebelum Anda mengubahnya: panggilan per menit, own time per panggilan, tingkat error, hari terakhir dibandingkan sisa minggu ini, dan aplikasi yang menjalankannya. Tool ini menerima method, `METHOD host` keluar, atau statement seperti `pg SELECT orders`. |
| `find_regressions`       | Rilis yang memperburuk keadaan: tingkat error server (5xx) dan latensi sebelum vs. sesudah setiap batas rilis, beserta operasi spesifik yang mengalami degradasi oleh masing-masing rilis. |
| `get_release_verdict`    | Putusan untuk satu rilis: apa yang berubah dalam perilaku kode (host keluar dan statement yang ditambahkan, panggilan yang dilakukan lebih atau kurang sering, grup error baru, route yang menjadi sepi) dan apakah terjadi regresi. |
| `diff_release`           | Bentuk statement, panggilan keluar, dan method NestJS yang jumlah panggilan per request atau own time per panggilannya berubah melewati satu batas rilis: N+1 baru, panggilan eksternal yang ditambahkan atau dihapus, method yang kodenya sendiri menjadi lebih lambat. |
| `verify_fix`             | Apakah suatu rilis memperbaiki grup error, dinilai berdasarkan request rilis tersebut sendiri pada route tempat error terjadi: diperbaiki, belum diperbaiki, terlalu dini untuk dipastikan, atau data tidak mencukupi. Jumlah berasal dari baris request yang tidak pernah disampel, dan tool ini tidak menulis apa pun. |
| `list_slow_operations`   | Operasi HTTP paling lambat dalam jendela waktu, diurutkan berdasarkan p95, disertai volume, sehingga upaya difokuskan pada yang lambat _dan_ ramai. |
| `get_operation_details`  | Satu route: ringkasan latensi dan error ditambah request individual terbaru, masing-masing dengan durasi, status, dan `traceId`.                 |
| `get_trace`              | Sebuah `traceId` yang diurai menjadi setiap eksekusi yang berjalan di bawahnya - lintas layanan, request, dan job - masing-masing dengan pohon span-nya. |
| `get_trace_logs`         | Setiap baris log yang dipancarkan di bawah sebuah `traceId`, secara berurutan.                                                                    |
| `list_error_groups`      | Error yang dikelompokkan berdasarkan fingerprint, diurutkan berdasarkan jumlah kemunculan, dengan class, contoh pesan dan stack trace, pertama/terakhir terlihat, dan rilis yang memperkenalkannya. |
| `get_error_details`      | Kemunculan terbaru dari satu class error: pesan, status, pengguna, dan `traceId` per kemunculan, ditambah ringkasan.                              |
| `get_error_trend`        | Apakah error meningkat atau menurun selama jendela waktu, yang sudah diklasifikasikan sebagai suatu arah tren.                                    |
| `get_affected_users`     | Jangkauan dampak dari satu class error: pengguna akhir mana yang mengalaminya dan seberapa sering.                                                |
| `list_jobs`              | Performa background job dalam jendela waktu, per nama job dan queue: volume, durasi, dan jumlah kegagalan.                                        |
| `get_job_details`        | Satu nama job pada satu queue: ringkasan durasi dan waktu tunggu ditambah eksekusi individual terbaru, masing-masing dengan status dan `traceId`. |
| `list_classes`, `get_class_methods` | Ke mana waktu dihabiskan per class NestJS, seperti pada tampilan **Services** (own time, total time, panggilan, error), lalu method mana dari class yang sibuk tersebut yang paling banyak menghabiskan waktu. |
| `get_service_map`        | Siapa memanggil siapa di seluruh project: aplikasinya, queue yang dikerjakannya, database yang di-query, dan host eksternal yang dipanggilnya, masing-masing dengan panggilan, error, dan durasi rata-rata. |
| `get_frontend_overview`  | Bagaimana performa web frontend bagi penggunanya: tampilan halaman, Skor Performa 0-100, Web Vitals p75 beserta peringkatnya, error JavaScript per 1.000 tampilan, porsi waktu muat yang dihabiskan menunggu API, dan route yang paling layak diperbaiki. |
| `list_frontend_errors`, `get_frontend_error` | Grup error JavaScript frontend, yang paling ramai terlebih dahulu, lalu satu grup: frame-nya yang dipetakan ke kode sumber, breadcrumb dari kemunculan terbarunya, pengguna yang terdampak, dan kemunculan terbaru beserta trace id untuk `get_trace`. |
| `get_paint_waits`        | Mengapa largest paint halaman lambat ketika API menjadi penyebabnya: panggilan API pada jalurnya dan operasi Nest yang menjawabnya, beserta p75 server dan ke mana waktu dihabiskan, method demi method. |
| `list_costly_clicks`     | Klik dan penekanan tombol yang panggilan API-nya menghabiskan waktu server backend Nest paling banyak, beserta operasi yang menjawab setiap panggilan. |
| `get_endpoint_callers`   | Halaman frontend yang memanggil satu endpoint Nest, dan apakah dipanggil saat dimuat atau saat diklik - layak ditanyakan sebelum mengubah controller-nya. |
| `list_issues`, `get_issue` | Issue di seluruh project Anda, dan satu issue beserta komentar dan aktivitasnya.                                                                |
| `get_incident_record`    | Catatan yang ditinggalkan sebuah issue: tentang apa issue itu, kapan dimulai, rilis yang membawanya, siapa yang terdampak, rilis yang memperbaikinya, dan bagaimana verifikasinya berjalan, dalam satu linimasa. |
| `list_slos`              | SLO suatu project dengan status terkini dan laju konsumsi error-budget.                                                                           |
| `list_rule_violations`   | [Aturan produksi](/observability/production-rules) suatu project, bagaimana masing-masing bertahan selama jendela waktu, dan trace yang melanggarnya. |
| `list_alert_rules`, `list_alert_events` | Aturan alert di setiap project yang dapat Anda lihat, beserta riwayat pemicuannya.                                                                |

Selain menyiapkan layanan, menyelesaikan issue, dan menyematkan aturan produksi, tidak ada yang dapat dibuat atau diubah melalui MCP, termasuk aturan alert, status grup error, dan aturan produksi yang sudah ada. Semua itu tetap berada di dashboard. Tool frontend membaca apa yang dilaporkan browser SDK (lihat [Web frontend](/observability/dashboard#frontend-web)), dan `get_trace` juga mencakup browser: untuk trace yang dimulai oleh sebuah halaman, tool ini menambahkan tampilan halaman beserta vitals dan panggilannya, serta error JavaScript halaman tersebut. Hasil tool juga menghilangkan seri grafik per rentang waktu (time-bucketed) yang dikembalikan endpoint dashboard, karena ratusan nilai bucket menghabiskan konteks dan menyampaikan informasi lebih sedikit daripada ringkasan yang diturunkan darinya.

#### Menyiapkan layanan

Ini adalah tool yang melakukan penulisan data. Masing-masing melewati layanan yang sama dengan tombol dashboard yang sesuai, sehingga peran Anda pada project dan batas paket Anda berlaku persis seperti di sana, dan penolakan akan dikembalikan sebagai jawaban tool. Tidak ada yang dapat dihapus, diganti namanya, atau dicabut melalui MCP.

| Tool                 | Apa yang dilakukannya |
| -------------------- | --------------------- |
| `list_applications`  | Aplikasi dalam satu project. Periksa terlebih dahulu sebelum membuat duplikat. |
| `create_project`     | Membuat project, di dalam tim yang sudah ada (teruskan id-nya) atau tim baru yang dinamai sesuai project. |
| `create_application` | Mendaftarkan satu layanan NestJS dalam sebuah project. Namanya tidak dapat diubah melalui MCP dan harus cocok dengan `serviceId` yang Anda berikan ke SDK. |
| `create_api_key`     | Menerbitkan pasangan key yang digunakan SDK untuk autentikasi. Secret hanya dikembalikan sekali; client yang baik akan menuliskannya ke file environment yang diabaikan oleh git dan tidak mengulanginya. |
| `resolve_issue`      | Menandai issue sebagai selesai setelah perbaikan dirilis, yang memulai verifikasi terhadap baseline sebelum insiden. |
| `create_production_rule` | Menyematkan [aturan produksi](/observability/production-rules) pada satu operasi: apa yang boleh dipanggil oleh setiap request atau job, dan berapa kali. Memerlukan akses Write dan paket berbayar; mengedit dan menghapus aturan tetap dilakukan di dashboard. |

Dengan tool ini, seorang agen dapat membawa repository dari "belum terinstrumentasi" menjadi "melaporkan" dalam satu request: *"Siapkan NestJS Observe untuk layanan ini"* menjadi `list_projects` → `create_application` → `create_api_key`, diikuti dengan instalasi dan tiga pengeditan kode dari [panduan SDK](/observability/sdk).
