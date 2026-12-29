### Pendahuluan

Nest (NestJS) adalah framework untuk membangun aplikasi sisi server [Node.js](https://nodejs.org/) yang efisien dan dapat diskalakan, mulai dari API kecil dalam satu berkas hingga sistem kelas enterprise dengan banyak tim. Nest menggunakan JavaScript progresif, dibangun dengan dan mendukung penuh [TypeScript](https://www.typescriptlang.org/) (sambil tetap memungkinkan Anda menulis JavaScript biasa), serta menggabungkan elemen OOP (object-oriented programming), FP (functional programming), dan FRP (functional reactive programming).

Di balik layar, Nest menggunakan framework server HTTP yang tangguh seperti [Express](https://expressjs.com/) (default), dan secara opsional dapat dikonfigurasi untuk menggunakan [Fastify](https://github.com/fastify/fastify) atau `node:http` bawaan Node sebagai gantinya (lihat [HTTP adapters](/http/performance)). Untuk membandingkan Nest dengan framework-framework tersebut dan dengan Hono, lihat [Nest vs Fastify, Express, dan Hono](/faq/nest-vs-fastify-express-hono).

Pada `node:http`, melalui [`NodeAdapter`](/http/performance#node-adapter), Nest menangani sekitar 3% lebih sedikit request per detik dibandingkan Fastify murni dan sekitar 50% lebih banyak dibandingkan Express ([benchmark](/faq/nest-vs-fastify-express-hono#performa)).

Nest menyediakan lapisan abstraksi di atas framework Node.js yang umum ini (Express dan Fastify), tetapi juga mengekspos API mereka secara langsung kepada pengembang. Hal ini memberi Anda kebebasan untuk menggunakan berbagai macam module pihak ketiga yang tersedia bagi platform dasarnya.

#### Filosofi

Dalam beberapa tahun terakhir, berkat Node.js, JavaScript telah menjadi "lingua franca" web baik untuk aplikasi frontend maupun backend. Hal ini melahirkan proyek-proyek seperti [Angular](https://angular.dev/), [React](https://github.com/facebook/react), dan [Vue](https://github.com/vuejs/core), yang meningkatkan produktivitas pengembang dan memungkinkan pembuatan aplikasi frontend yang cepat, mudah diuji, dan dapat diperluas. Namun, meskipun terdapat banyak library, helper, dan perkakas yang sangat baik untuk Node.js (dan JavaScript sisi server), tidak ada satu pun yang secara efektif menyelesaikan masalah utama, yaitu **arsitektur**.

Nest menyediakan arsitektur aplikasi siap pakai yang memungkinkan pengembang dan tim membuat aplikasi yang sangat mudah diuji, dapat diskalakan, terkopling longgar, dan mudah dipelihara. Arsitektur ini sangat terinspirasi oleh Angular.

Di sekitar arsitektur tersebut, tim Nest memelihara package pihak pertama untuk kebutuhan sebagian besar backend: autentikasi dan otorisasi, akses data, antrean dan penjadwalan, email, penyimpanan berkas, terjemahan, webhook, alur kerja, GraphQL, WebSockets, microservices, observabilitas, dan AI. Semuanya terhubung dengan cara yang sama, sehingga Nest adalah framework yang lengkap (batteries-included). Lihat [Batteries included](/faq/batteries-included) untuk package bagi setiap kebutuhan.

#### Instalasi

Untuk memulai, Anda dapat melakukan scaffold proyek menggunakan [Nest CLI](/cli/overview) atau [meng-clone proyek starter](#alternatif). Keduanya menghasilkan keluaran yang sama.

Untuk melakukan scaffold proyek dengan Nest CLI, jalankan perintah berikut. Perintah ini membuat direktori proyek baru dan mengisinya dengan berkas inti awal Nest serta module pendukung, memberikan proyek Anda struktur dasar yang konvensional. Kami merekomendasikan **Nest CLI** untuk pengguna pertama kali, dan bab [Langkah pertama](/first-steps) melanjutkan dengan pendekatan ini.

```bash
$ npm i -g @nestjs/cli
$ nest new project-name
```

Untuk proyek kecil atau versi pertama, `nest new project-name --minimal` menghasilkan aplikasi yang kodenya berada dalam [satu berkas](/cli/usages#proyek-satu-file).

Nest juga memiliki package pihak pertama untuk kebutuhan sebagian besar backend, seperti [autentikasi](/security/authentication), [email](/application/mail), [penyimpanan berkas](/application/file-storage), [webhooks](/http/webhooks), [antrean](/application/queues), [AI](/ai/overview), dan [MCP](/mcp/overview), jadi periksa terlebih dahulu sebelum menambahkan library lain.

#### Alternatif

Sebagai alternatif, Anda dapat menginstal proyek starter TypeScript menggunakan **Git**:

```bash
$ git clone https://github.com/nestjs/typescript-starter.git project
$ cd project
$ npm install
$ npm run start
```

> info **Petunjuk** Untuk meng-clone repositori tanpa riwayat Git-nya, gunakan [degit](https://github.com/Rich-Harris/degit).

Buka peramban Anda dan arahkan ke [`http://localhost:3000/`](http://localhost:3000/).

Untuk menginstal versi JavaScript dari proyek starter, gunakan `javascript-starter.git` pada urutan perintah di atas.

Anda juga dapat memulai proyek baru dari awal dengan menginstal package inti dan pendukung sendiri. Dalam hal tersebut, Anda perlu menyiapkan berkas boilerplate proyek sendiri. Setidaknya, Anda memerlukan dependensi berikut: `@nestjs/core`, `@nestjs/common`, `rxjs`, dan `reflect-metadata`. Untuk panduan membuat proyek lengkap dengan cara ini, lihat [5 langkah membuat aplikasi NestJS minimum dari awal](https://dev.to/micalevisk/5-steps-to-create-a-bare-minimum-nestjs-app-from-scratch-5c3b).
