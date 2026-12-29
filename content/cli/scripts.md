### Nest CLI dan skrip

Bagian ini menjelaskan bagaimana perintah `nest` berinteraksi dengan compiler dan skrip, untuk membantu personel DevOps mengelola lingkungan pengembangan.

Aplikasi Nest adalah aplikasi TypeScript **standar** yang harus dikompilasi ke JavaScript sebelum dapat dijalankan. Ada berbagai cara untuk menangani langkah kompilasi, dan pengembang maupun tim bebas memilih cara yang paling sesuai untuk mereka. Dengan mempertimbangkan hal tersebut, Nest menyediakan serangkaian alat siap pakai yang bertujuan untuk:

- Menyediakan proses build/eksekusi standar yang tersedia di command line dan bekerja dengan nilai bawaan yang wajar.
- Menjaga proses build/eksekusi tetap **terbuka**, sehingga pengembang dapat mengakses alat yang mendasarinya secara langsung dan menyesuaikannya menggunakan fitur dan opsi aslinya.
- Tetap menjadi framework TypeScript/Node.js yang sepenuhnya standar, sehingga alat eksternal apa pun yang dipilih tim dapat mengelola seluruh pipeline kompilasi/deploy/eksekusi.

Nest mencapai hal ini melalui kombinasi perintah `nest`, compiler TypeScript yang terpasang secara lokal, dan skrip `package.json`. Bagian di bawah ini menjelaskan bagaimana bagian-bagian ini bekerja bersama, apa yang terjadi pada setiap langkah proses build/eksekusi, dan cara menyesuaikan perilaku tersebut.

#### Biner nest

Perintah `nest` adalah biner tingkat OS (yaitu dijalankan dari command line OS). Perintah ini mencakup tiga area berbeda yang dijelaskan di bawah ini. Kami menyarankan untuk menjalankan subperintah build (`nest build`) dan eksekusi (`nest start`) melalui skrip `package.json` yang dibuat saat Anda melakukan scaffold proyek (lihat [typescript starter](https://github.com/nestjs/typescript-starter) jika Anda lebih suka memulai dengan meng-clone repository alih-alih menjalankan `nest new`).

#### Build

`nest build` adalah wrapper di sekitar compiler `tsc` atau `swc` standar (untuk [proyek standar](/cli/overview#struktur-proyek)) atau bundler Rspack (untuk [monorepo](/cli/overview#struktur-proyek)). Selain menangani `tsconfig-paths` dan menjalankan plugin CLI yang diaktifkan, perintah ini tidak menambahkan fitur atau langkah kompilasi sendiri. Perintah ini ada karena sebagian besar pengembang, terutama saat baru memulai dengan Nest, tidak perlu menyesuaikan opsi compiler (misalnya, di dalam file `tsconfig.json`), yang bisa cukup rumit.

Lihat dokumentasi [nest build](/cli/usages#nest-build) untuk detail lebih lanjut.

#### Eksekusi

`nest start` memastikan proyek telah di-build (sama seperti `nest build`), lalu memanggil perintah `node` secara portabel untuk menjalankan aplikasi yang telah dikompilasi. Seperti halnya build, Anda dapat menyesuaikan proses ini melalui perintah `nest start` dan opsinya, atau menggantinya sepenuhnya. Keseluruhan proses ini adalah pipeline build dan eksekusi TypeScript standar, dan Anda dapat mengelolanya sebagaimana mestinya.

Lihat dokumentasi [nest start](/cli/usages#nest-start) untuk detail lebih lanjut.

#### Pembuatan (Generation)

Perintah `nest generate` membuat komponen baru, atau aplikasi dan library baru di dalam workspace. (Untuk membuat proyek baru, gunakan `nest new`.)

#### Skrip package

Menjalankan perintah `nest` di tingkat perintah OS mengharuskan biner `nest` terpasang secara global. Ini adalah fitur npm standar di luar kendali langsung Nest. Salah satu konsekuensinya adalah biner `nest` yang terpasang secara global **tidak** dikelola sebagai dependensi proyek di `package.json`, sehingga dua pengembang dapat menjalankan dua versi yang berbeda. Solusi standarnya adalah menggunakan skrip package, sehingga Anda dapat memperlakukan alat yang digunakan pada langkah build dan eksekusi sebagai dependensi pengembangan.

Saat Anda menjalankan `nest new`, atau meng-clone [typescript starter](https://github.com/nestjs/typescript-starter), Nest mengisi skrip `package.json` proyek baru dengan perintah seperti `build` dan `start`. Nest juga memasang alat compiler yang mendasarinya (seperti `typescript`) sebagai **dev dependencies**.

Anda menjalankan skrip build dan eksekusi dengan perintah seperti:

```bash
$ npm run build
```

dan

```bash
$ npm run start
```

Perintah ini menggunakan script runner npm untuk menjalankan `nest build` atau `nest start` dengan biner `nest` yang **terpasang secara lokal**. Dengan menggunakan skrip package bawaan ini, Anda mendapatkan manajemen dependensi penuh atas perintah Nest CLI\*. Dengan mengikuti penggunaan yang **disarankan** ini, semua anggota organisasi Anda menjalankan versi perintah yang sama.

\*Ini berlaku untuk perintah `build` dan `start`. Perintah `nest new` dan `nest generate` bukan bagian dari pipeline build/eksekusi, sehingga beroperasi dalam konteks berbeda dan tidak dilengkapi skrip `package.json` bawaan.

Kami menyarankan sebagian besar pengembang dan tim menggunakan skrip package untuk melakukan build dan menjalankan proyek Nest mereka. Anda dapat menyesuaikan perilaku skrip ini melalui opsinya, serta menyesuaikan file konfigurasi `tsc`, `swc`, atau Rspack (misalnya, `tsconfig.json`) sesuai kebutuhan. Anda juga bebas menjalankan proses build yang sepenuhnya kustom untuk mengompilasi TypeScript (atau bahkan menjalankan TypeScript secara langsung dengan `ts-node`).

#### Kompatibilitas mundur

Karena aplikasi Nest adalah aplikasi TypeScript murni, versi sebelumnya dari skrip build/eksekusi Nest tetap dapat berjalan. Anda tidak wajib memperbaruinya. Anda dapat mengadopsi perintah `nest build` dan `nest start` saat Anda sudah siap, atau tetap menjalankan skrip Anda sebelumnya maupun skrip yang telah disesuaikan.

#### Migrasi

Anda tidak wajib melakukan perubahan apa pun, tetapi Anda mungkin ingin beralih ke perintah CLI alih-alih menggunakan alat seperti `tsc-watch` atau `ts-node`. Untuk melakukannya, pasang versi terbaru `@nestjs/cli` baik secara global maupun lokal:

```bash
$ npm install -g @nestjs/cli
$ cd /some/project/root/folder
$ npm install -D @nestjs/cli
```

Kemudian ganti `scripts` yang didefinisikan di `package.json` dengan yang berikut ini:

```typescript
"build": "nest build",
"start": "nest start",
"start:dev": "nest start --watch",
"start:debug": "nest start --debug --watch",
```
