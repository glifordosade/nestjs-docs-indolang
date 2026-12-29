### Tutorial backend Node.js

Tutorial langkah demi langkah yang membangun backend Node.js lengkap dalam TypeScript dengan NestJS: API REST dan GraphQL, MongoDB, microservices, server MCP, dan AI.

Setiap tutorial membangun satu aplikasi seperti yang benar-benar dirilis oleh berbagai tim, dari proyek kosong hingga kode yang siap Anda deploy, dan menautkan ke bab-bab dokumentasi ini untuk detail setiap bagian. Semua tutorial menggunakan API terkini: validasi dengan schema Zod, adapter Node, [`@nestjs/authentication`](/security/authentication), dan Drizzle di PostgreSQL, atau Mongoose di MongoDB. Setiap cuplikan kode berasal dari aplikasi yang telah dibangun dan diuji, dan setiap output di halaman ini berasal dari hasil menjalankannya. Setiap aplikasi yang sudah selesai juga tersedia di GitHub, sebagai `nestjs/example-<slug>`: misalnya [nestjs/example-rest-api-jwt-authentication](https://github.com/nestjs/example-rest-api-jwt-authentication).

Sebagian besar backend hanyalah CRUD biasa, jadi tutorial-tutorial ini berfokus pada bagian yang tidak biasa: apa yang terjadi saat dua request tiba bersamaan, saat client mencoba ulang, atau saat token dicuri. Masing-masing menguji jaminan tersebut terhadap database nyata, bukan mock.

#### Dari mana memulai

Mulailah dengan [Membangun REST API dengan autentikasi JWT di Node.js](/tutorials/rest-api-jwt-authentication). Tutorial ini dimulai dari satu berkas, lalu menambahkan validasi request, database PostgreSQL, pendaftaran dengan access token dan refresh token, rate limiting, header keamanan, dokumen OpenAPI, pemeriksaan kesehatan, log JSON, dan pengujian end-to-end.

Sebagian besar tutorial lainnya dimulai dari aplikasi jadinya, lalu menambahkan apa yang dibutuhkan oleh tugas masing-masing. Sebaliknya, [Menerima pembayaran dengan webhook](/tutorials/payments-webhooks) melanjutkan backend e-commerce.

Jika Anda menggunakan MongoDB, mulailah dengan [Membangun CRUD REST API dengan Node.js dan MongoDB](/tutorials/mongodb-crud-api). Tutorial tersebut berdiri sendiri dan dimulai dari proyek kosong.

#### Daftar tutorial

| Tutorial | Apa yang Anda bangun | Bagian sulit yang diselesaikan |
| --- | --- | --- |
| [REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication) | API catatan dengan pendaftaran, access token dan refresh token, PostgreSQL, OpenAPI, pemeriksaan kesehatan, dan pengujian | Penggunaan ulang refresh token, timing sign-in yang membocorkan akun, operasi tulis yang mengalami race condition |
| [Login Google](/tutorials/google-login) | Masuk dengan Google untuk API catatan: ID token dari aplikasi web dan seluler, ditukar dengan JWT milik API sendiri, dan akun yang terhubung | Tidak pernah menyerahkan akun kepada siapa pun yang mendaftar dengan email tersebut lebih dulu, dan satu akun berapa pun banyaknya sign-in pertama yang bersaing |
| [CRUD REST API dengan MongoDB](/tutorials/mongodb-crud-api) | Katalog produk di MongoDB melalui Mongoose: buat, daftar, ambil, pembaruan sebagian, dan hapus | ID yang tidak valid dan SKU duplikat yang bukan error 500, injeksi operator, halaman yang tidak pernah mengulang atau melewatkan produk, dan pengeditan yang tidak saling menimpa |
| [API GraphQL](/tutorials/graphql-api) | API GraphQL untuk blog: postingan dengan draf, komentar, paginasi cursor, mutasi sign-in, dan langganan komentar, di Apollo dan PostgreSQL | Query N+1 yang di-batch per request, draf dan email yang disembunyikan di setiap jalur, kode error yang dapat ditindaklanjuti client, dan WebSocket yang menerapkan pemeriksaan sama seperti HTTP |
| [Backend e-commerce](/tutorials/ecommerce-backend) | Katalog yang hanya diedit staf, keranjang belanja, checkout, pembatalan, dan pengiriman | Tidak pernah menjual melebihi stok, berapa pun banyaknya pelanggan yang checkout secara bersamaan |
| [Backend SaaS multi-tenant](/tutorials/multi-tenant-saas) | Organisasi, peran, undangan email, proyek milik tenant, log audit | Menjaga setiap query tetap di dalam tenant-nya, dan tidak pernah kehilangan pemilik terakhir sebuah organisasi |
| [API manajemen proyek](/tutorials/project-management-api) | Proyek, tugas, dan komentar, pembaruan langsung melalui Server-Sent Events, pengingat tenggat waktu | Izin yang diperiksa per catatan, dan perubahan status yang tidak saling menimpa |
| [Backend chat real-time](/tutorials/realtime-chat) | Gateway WebSocket dengan ruang obrolan, riwayat pesan, status kehadiran, dan indikator mengetik | Mengautentikasi socket, dan memeriksa keanggotaan pada setiap pesan |
| [Sistem pemesanan](/tutorials/booking-system) | Sumber daya yang dapat dipesan, slot kosong per hari, pemesanan, dan pembatalan | Tidak ada pemesanan ganda, dijamin oleh database |
| [Email dan background job](/tutorials/background-jobs) | Email selamat datang dan ringkasan harian, dikirim dari antrean BullMQ | Email yang tidak pernah hilang atau terkirim dua kali, dan pekerjaan terjadwal yang berjalan pada satu instance |
| [Layanan unggah berkas](/tutorials/file-uploads) | Unggahan, unduhan, tautan kedaluwarsa, dan kuota per pengguna, di disk atau S3 | Memeriksa tipe dan ukuran saat streaming, dan kuota saat unggahan bersamaan |
| [Pembayaran dengan webhook](/tutorials/payments-webhooks) | Pembayaran untuk backend e-commerce, dikonfirmasi oleh webhook bertanda tangan dari provider | Menerapkan setiap event pembayaran tepat satu kali, dalam urutan apa pun |
| [Backend chat AI](/tutorials/ai-chat-backend) | Chatbot atas catatan pengguna, dengan alat dan jawaban yang di-stream ke browser | Alat yang hanya melihat data milik pengguna sendiri, dan menghentikan model saat browser ditutup |
| [Server MCP](/tutorials/mcp-server) | Server MCP untuk helpdesk: alat untuk mencari dan membalas tiket, tiket sebagai resource, prompt balasan, melalui Streamable HTTP dan stdio | Access token OAuth yang diverifikasi sebagai resource server, token satu tim tidak pernah menjangkau tiket tim lain, dan scope tulis yang tidak dapat dilewati model |
| [Microservices dengan RabbitMQ](/tutorials/microservices-rabbitmq) | API pesanan dan worker pemenuhan dalam satu monorepo, berkomunikasi melalui RabbitMQ dengan event dan request-response | Pesan tidak pernah hilang akibat crash atau gangguan broker, pesan bermasalah masuk dead-letter, setiap event ditangani satu kali |

#### Yang Anda butuhkan

- Node.js 22 atau lebih baru, dan [Nest CLI](/cli/overview).
- Docker, untuk menjalankan PostgreSQL secara lokal, MongoDB, RabbitMQ, dan Redis bagi tutorial yang menggunakannya.
- `curl`, untuk mencoba endpoint. Setiap tutorial juga menyajikan dokumen OpenAPI-nya dengan Swagger UI.

Tutorial chat AI berjalan tanpa API key provider model: tutorial ini menggunakan model berskrip, dan menampilkan konfigurasi untuk model yang sesungguhnya.

#### Selengkapnya

- Menentukan apakah Nest cocok untuk proyek Anda: [Nest vs Fastify, Express dan Hono](/faq/nest-vs-fastify-express-hono).
- Memindahkan aplikasi yang sudah ada: [Bermigrasi dari Express](/migrating/express) dan [Bermigrasi dari Fastify](/migrating/fastify).
- Melihat apa yang dilakukan API Anda di produksi: [NestJS Observe](/observability/overview).
