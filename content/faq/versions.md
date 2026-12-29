### Kompatibilitas versi

Halaman ini mencantumkan versi Node.js dan RxJS yang kompatibel dengan setiap versi mayor Nest, serta menjelaskan cara memindahkan proyek dari satu versi mayor ke versi berikutnya.

Untuk memeriksa versi yang digunakan sebuah proyek, jalankan `nest info` di direktori root-nya, atau lihat versi `@nestjs/core` di `package.json`.

#### Tabel kompatibilitas

| Nest | Node.js | RxJS | Dirilis |
| --- | --- | --- | --- |
| 12.x | v20.19+, atau v22.12+ pada jalur 22.x | 7.1+ | Agustus 2026 |
| 11.x | v20+ | 7.1+ | Januari 2025 |
| 10.x | v16+ | 7.1+ | Juni 2023 |
| 9.x | v12+, kecuali v13 | 7.1+ | Juli 2022 |
| 8.x | v10.13+, kecuali v13 | 7.1+ | Juli 2021 |

Kolom **Node.js** menunjukkan versi yang diminta oleh dokumentasi setiap versi mayor untuk menjalankan aplikasi. Di Nest 12, generator CLI (`nest new`, `nest generate`, dan `nest upgrade`) memerlukan rilis yang lebih baru dari itu. Lihat persyaratan Node.js pada [panduan migrasi](/migration-guide) untuk detailnya.

Kolom **RxJS** menunjukkan rentang peer dependency `rxjs` dari `@nestjs/core` dan `@nestjs/common`, yaitu `^7.1.0` pada semua versi ini.

Package pendamping, seperti `@nestjs/config` atau `@nestjs/swagger`, mengikuti jalur rilisnya masing-masing. Gunakan rilis yang `peerDependencies`-nya menerima versi mayor `@nestjs/core` dan `@nestjs/common` yang digunakan proyek Anda.

#### Berpindah antar versi mayor

Setiap panduan migrasi mencakup satu langkah, dari satu versi mayor ke versi berikutnya. Situs ini selalu menampilkan panduan untuk langkah terbaru. Panduan untuk langkah-langkah sebelumnya tetap tersedia di dokumentasi arsip versi tujuan peningkatannya:

| Dari | Ke | Panduan migrasi |
| --- | --- | --- |
| v11 | v12 | [Panduan migrasi](/migration-guide) |
| v10 | v11 | [docs.nestjs.com/v11/migration-guide](https://docs.nestjs.com/v11/migration-guide) |
| v9 | v10 | [docs.nestjs.com/v10/migration-guide](https://docs.nestjs.com/v10/migration-guide) |
| v8 | v9 | [docs.nestjs.com/v9/migration-guide](https://docs.nestjs.com/v9/migration-guide) |
| v7 | v8 | [docs.nestjs.com/v8/migration-guide](https://docs.nestjs.com/v8/migration-guide) |

Karena setiap panduan hanya menjelaskan perubahan antara dua versi mayor yang berurutan, tingkatkan proyek yang tertinggal beberapa versi **satu versi mayor sekaligus**. Ikuti panduan secara berurutan, dan pastikan aplikasi berhasil di-build serta pengujiannya lolos sebelum Anda memulai langkah berikutnya. Sebelum setiap langkah, periksa bahwa versi Node.js Anda sesuai dengan baris target pada tabel di atas.

Untuk langkah dari v11 ke v12, CLI menyediakan perintah `nest upgrade`, yang memperbarui package Anda dan menerapkan bagian mekanis dari migrasi. Lihat [nest upgrade](/cli/usages#nest-upgrade) untuk detailnya. Perintah ini tidak berjalan pada proyek yang lebih lama dari v11, jadi tingkatkan proyek tersebut ke v11 terlebih dahulu.

Untuk langkah-langkah sebelumnya, perbarui package sendiri. Package framework (`@nestjs/core`, `@nestjs/common`, `@nestjs/testing`, serta package `@nestjs/platform-*`, `@nestjs/microservices`, dan `@nestjs/websockets` yang Anda gunakan), begitu pula `@nestjs/cli` dan `@nestjs/schematics`, berbagi nomor versi mayor Nest yang sama. Pindahkan semuanya ke versi mayor target dalam satu perintah, agar npm menyelesaikan peer dependency-nya secara bersamaan. npm mempertahankan setiap package di bagian `package.json` tempatnya semula. Sebagai contoh, dari v10 ke v11:

```bash
$ npm i @nestjs/core@11 @nestjs/common@11 @nestjs/platform-express@11 @nestjs/testing@11 @nestjs/cli@11 @nestjs/schematics@11
```

> info **Petunjuk** Jika package lain di proyek Anda, seperti `@nestjs/config` atau `@nestjs/swagger`, tidak menerima versi mayor target di `peerDependencies`-nya, npm akan melaporkan konflik peer dependency untuk package tersebut. Tambahkan package tersebut ke perintah yang sama, pada rilis yang menerima versi mayor target. Untuk melihat apa yang diterima suatu rilis, jalankan `npm view <package>@<version> peerDependencies`.

#### Versi mayor sebelumnya

Dokumentasi untuk versi mayor sebelumnya, hingga v4, tetap tersedia di path-nya masing-masing, misalnya [docs.nestjs.com/v11](https://docs.nestjs.com/v11) atau [docs.nestjs.com/v10](https://docs.nestjs.com/v10).
