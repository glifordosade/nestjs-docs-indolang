### Ikhtisar

[Nest CLI](https://github.com/nestjs/nest-cli) adalah alat baris perintah yang membantu Anda menginisialisasi, mengembangkan, dan memelihara aplikasi Nest. Alat ini membuat kerangka proyek, menjalankannya dalam mode pengembangan, serta melakukan build dan bundle untuk produksi. Alat ini juga menerapkan pola arsitektur praktik terbaik untuk mendorong aplikasi yang terstruktur dengan baik.

#### Instalasi

**Catatan**: Panduan ini menggunakan [npm](https://docs.npmjs.com/downloading-and-installing-node-js-and-npm) untuk menginstal package, termasuk Nest CLI. Anda dapat menggunakan package manager lain jika diinginkan. npm menawarkan beberapa cara untuk mengontrol bagaimana baris perintah OS Anda menyelesaikan biner `nest`. Di sini, kita menginstalnya secara global dengan opsi `-g`. Cara ini praktis, dan merupakan pendekatan yang diasumsikan oleh bagian dokumentasi lainnya. Perlu diingat bahwa ketika Anda menginstal package npm **apa pun** secara global, Anda bertanggung jawab untuk memastikan Anda menjalankan versi yang benar. Hal ini juga berarti bahwa semua proyek Anda menjalankan versi CLI yang **sama**. Alternatif yang masuk akal adalah program [npx](https://github.com/npm/cli/blob/latest/docs/lib/content/commands/npx.md) yang tersedia di dalam npm CLI (package manager lain memiliki fitur serupa), yang memastikan bahwa Anda menjalankan **versi terkelola** dari Nest CLI. Untuk informasi lebih lanjut, lihat [dokumentasi npx](https://github.com/npm/cli/blob/latest/docs/lib/content/commands/npx.md) atau tim DevOps Anda.

Instal CLI secara global menggunakan perintah `npm install -g` (lihat **Catatan** di atas untuk detail tentang instalasi global).

```bash
$ npm install -g @nestjs/cli
```

> info **Petunjuk** Sebagai alternatif, jalankan `npx @nestjs/cli@latest` untuk menggunakan CLI tanpa menginstalnya secara global.

#### Alur kerja dasar

Setelah CLI terinstal, Anda dapat memanggil perintah-perintahnya dari baris perintah OS Anda melalui berkas eksekusi `nest`. Untuk melihat daftar perintah yang tersedia, jalankan:

```bash
$ nest --help
```

Untuk mendapatkan bantuan terperinci mengenai suatu perintah, tambahkan `--help` padanya. Ganti `generate` dengan perintah apa pun, seperti `new` atau `add`, pada contoh di bawah ini:

```bash
$ nest generate --help
```

Untuk membuat, melakukan build, dan menjalankan proyek Nest baru dalam mode pengembangan, masuklah ke folder yang akan berisi proyek baru Anda dan jalankan perintah berikut:

```bash
$ nest new my-nest-project
$ cd my-nest-project
$ npm run start:dev
```

Perintah `new` meminta Anda memilih sistem module: ESM (bawaan), yang menggunakan Vitest untuk pengujian, atau CommonJS, yang menggunakan Jest. Keduanya menggunakan oxlint untuk linting. Lihat [`nest new`](/cli/usages#nest-new) untuk pertanyaan dan opsi lainnya.

Di peramban Anda, buka [http://localhost:3000](http://localhost:3000) untuk melihat aplikasi baru berjalan. Aplikasi akan dikompilasi ulang dan dimuat ulang secara otomatis setiap kali Anda mengubah berkas sumber.

> info **Petunjuk** Untuk build yang lebih cepat, kami merekomendasikan [builder SWC](/recipes/swc), yang sekitar 10x lebih cepat daripada kompilator TypeScript bawaan.

> info **Petunjuk** Untuk proyek kecil, `nest new my-nest-project --minimal` menghasilkan aplikasi yang kodenya berada dalam satu berkas, yang dapat Anda kembangkan nanti. Lihat [Proyek satu berkas](/cli/usages#proyek-satu-file).

#### Struktur proyek

Saat Anda menjalankan `nest new`, Nest membuat folder baru dan mengisinya dengan aplikasi boilerplate. Anda dapat terus bekerja dalam struktur bawaan ini dan menambahkan komponen baru seperti yang dijelaskan di seluruh dokumentasi ini. Kami menyebut struktur proyek yang dihasilkan oleh `nest new` sebagai **mode standar**. Nest juga mendukung struktur alternatif untuk mengelola banyak proyek dan library, yang disebut **mode monorepo**.

Kedua mode tersebut hanya berbeda pada cara kerja proses **build** (mode monorepo menyederhanakan kompleksitas build yang dapat muncul dalam struktur proyek bergaya monorepo) dan pada dukungan [library](/cli/libraries) bawaan. Semua fitur Nest lainnya, dan dokumentasi ini, berlaku sama untuk keduanya. Anda dapat beralih dari mode standar ke mode monorepo kapan saja, sehingga Anda dapat menunda keputusan ini dengan aman saat masih mempelajari Nest.

Anda dapat menggunakan salah satu mode untuk mengelola banyak proyek. Tabel berikut merangkum perbedaannya:

| Fitur | Mode Standar | Mode Monorepo |
| ---------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------- |
| Banyak proyek | Struktur sistem berkas terpisah | Satu struktur sistem berkas |
| `node_modules` & `package.json` | Instance terpisah | Digunakan bersama di seluruh monorepo |
| Kompilator bawaan | `tsc` | rspack |
| Pengaturan kompilator | Ditentukan secara terpisah | Nilai bawaan monorepo yang dapat ditimpa per proyek |
| Berkas konfigurasi lint dan formatter | Ditentukan secara terpisah | Digunakan bersama di seluruh monorepo |
| Perintah `nest build` dan `nest start` | Target otomatis mengarah ke (satu-satunya) proyek dalam konteks | Target mengarah ke **proyek bawaan** di dalam monorepo |
| Library | Dikelola secara manual, biasanya melalui pemaketan npm | Dukungan bawaan, termasuk manajemen path dan bundling |

Lihat [Workspaces](/cli/monorepo) dan [Library](/cli/libraries) untuk detail lebih lanjut guna membantu Anda memutuskan mode mana yang paling sesuai untuk Anda.

<app-banner-courses></app-banner-courses>

#### Sintaks perintah CLI

Semua perintah `nest` mengikuti format yang sama:

```bash
nest commandOrAlias requiredArg [optionalArg] [options]
```

Sebagai contoh:

```bash
$ nest new my-nest-project --dry-run
```

Di sini, `new` adalah _commandOrAlias_; aliasnya adalah `n`. `my-nest-project` adalah _requiredArg_. Jika Anda tidak memberikan _requiredArg_ pada baris perintah, `nest` akan memintanya. Opsi `--dry-run` memiliki bentuk pendek `-d`. Oleh karena itu, perintah berikut setara dengan perintah di atas:

```bash
$ nest n my-nest-project -d
```

Sebagian besar perintah, dan beberapa opsi, memiliki alias. Jalankan `nest new --help` untuk melihatnya.

#### Ikhtisar perintah

Jalankan `nest <command> --help` untuk salah satu perintah berikut guna melihat opsinya. Lihat [referensi perintah CLI](/cli/usages) untuk penjelasan terperinci mengenai setiap perintah.

| Perintah | Alias | Deskripsi |
| ---------- | ----- | ---------------------------------------------------------------------------------------------- |
| `new` | `n` | Membuat kerangka aplikasi _mode standar_ baru beserta semua berkas boilerplate yang diperlukan untuk berjalan. |
| `generate` | `g` | Menghasilkan dan/atau memodifikasi berkas berdasarkan sebuah schematic. |
| `build` | | Mengompilasi aplikasi atau workspace ke dalam folder keluaran. |
| `start` | | Mengompilasi dan menjalankan aplikasi (atau proyek bawaan di dalam workspace). |
| `add` | | Mengimpor library yang telah dikemas sebagai **nest library**, dengan menjalankan schematic instalasinya. |
| `upgrade` | `update` | Meningkatkan proyek yang ada ke versi mayor NestJS terbaru. |
| `deploy` | | Melakukan deploy aplikasi Anda ke cloud, didukung oleh [Mau](https://mau.nestjs.com/). |
| `info` | `i` | Menampilkan informasi mengenai package Nest yang terinstal serta informasi sistem berguna lainnya. |

#### Persyaratan

Biner CLI sendiri berjalan pada **Node.js v20.11 atau lebih baru**, tetapi schematic di balik `nest new`, `nest generate`, dan `nest upgrade` (`@nestjs/schematics`) memerlukan **Node.js v22.22.3+, v24.15+, atau v26+**. Menjalankan aplikasi Nest memiliki batas minimum yang lebih rendah (lihat [Persyaratan Node.js](/migration-guide#nodejs-requirements) di panduan migrasi). Jika Anda menghasilkan kode pada mesin yang digunakan untuk pengembangan, gunakan rilis LTS aktif terbaru.

Nest CLI juga memerlukan biner Node.js yang dibangun dengan [dukungan internasionalisasi](https://nodejs.org/api/intl.html) (ICU), seperti biner resmi dari [halaman unduhan Node.js](https://nodejs.org/en/download). Jika Anda menemui kesalahan terkait ICU, periksa apakah biner Anda memenuhi persyaratan ini:

```bash
node -p process.versions.icu
```

Jika perintah tersebut mencetak `undefined`, biner Node.js Anda tidak memiliki dukungan internasionalisasi.
