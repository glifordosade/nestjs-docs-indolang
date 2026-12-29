### Batteries included

Nest adalah framework Node.js yang batteries-included (fitur lengkap bawaan), dengan package pihak pertama untuk autentikasi, akses data, antrean (queue), email, penyimpanan file, observabilitas, dan AI. Bersama dengan intinya (core), semuanya mencakup apa yang dibutuhkan sebuah backend di luar routing, mulai dari validasi dan konfigurasi hingga GraphQL, WebSockets, microservices, OpenAPI, dan pengujian. Halaman ini mencantumkannya berdasarkan kebutuhan, lengkap dengan bab yang mendokumentasikan masing-masing.

Setiap fitur bawaan adalah package tersendiri, sehingga sebuah proyek hanya menginstal apa yang digunakannya, dan semuanya terpasang dengan cara yang sama: module yang Anda impor, provider yang Anda injeksi, dan decorator pada class Anda.

#### Apa yang disertakan pada proyek baru

`nest new` menghasilkan proyek TypeScript dengan module, dependency injection, server HTTP, penyiapan pengujian, serta skrip untuk build, menjalankan, dan memantaunya (watch). CLI juga menyiapkan [NestJS Observe](/observability/overview) untuk tracing dan pemantauan error, serta agent skills resmi untuk coding agent. Lihat [Langkah pertama](/first-steps).

Berikut ini sudah disertakan dalam inti (core), tanpa package tambahan:

| Kebutuhan | Apa yang diberikan Nest kepada Anda |
| --- | --- |
| Validasi body request, parameter, dan query | [Validation pipes](/application/validation), dengan class dari class-validator atau Zod, Valibot, ArkType, dan library Standard Schema lainnya |
| Membentuk dan memfilter response | [Serialization](/application/serialization) |
| Melindungi route dan menangani error | [Guards](/guards), [interceptors](/interceptors), dan [exception filters](/exception-filters) |
| Header keamanan, perlindungan CSRF, dan CORS | [Header keamanan](/security/helmet), [perlindungan CSRF](/security/csrf), dan [CORS](/security/cors), pada setiap HTTP adapter |
| Cookies | [Cookies](/http/cookies), pada setiap HTTP adapter |
| Unggah file | [Unggah dan streaming file](/http/file-upload), dengan validator tipe dan ukuran. Di Fastify, instal `@fastify/multipart` juga |
| Streaming response dan server-sent events | [Streaming response](/http/streaming-responses) dan [Server-Sent Events](/http/server-sent-events) |
| Membuat versi API | [Versioning](/http/versioning) |
| Logging | [Logger](/application/logger) |
| Lifecycle hook dan graceful shutdown | [Lifecycle events](/fundamentals/lifecycle-events) |
| Konsol interaktif ke dalam aplikasi yang sedang berjalan | [REPL](/recipes/repl) |
| Menjalankan di atas Express, Fastify, atau `node:http` | [HTTP adapters](/http/performance) |

#### Package pihak pertama, berdasarkan kebutuhan

Package di bawah ini dikelola oleh tim inti Nest. Instal yang dibutuhkan proyek Anda dengan npm.

**Keamanan**

| Kebutuhan | Package | Bab |
| --- | --- | --- |
| Masuk (sign-in) dengan kata sandi, sesi, access dan refresh token, autentikasi dua faktor, magic link, OpenID Connect, dan API key | `@nestjs/authentication` | [Authentication](/security/authentication) |
| Izin yang diperiksa dalam kebijakan (policy) | `@nestjs/authorization` | [Authorization](/security/authorization) |
| Rate limiting | `@nestjs/throttler` | [Rate limiting](/security/rate-limiting) |
| Menandatangani dan memverifikasi JWT | `@nestjs/jwt` | [Passport (auth)](/recipes/passport) |

**Data**

| Kebutuhan | Package | Bab |
| --- | --- | --- |
| SQL dengan Drizzle ORM | `@nestjs/drizzle` | [Drizzle](/data/drizzle) |
| SQL dengan TypeORM | `@nestjs/typeorm` | [TypeORM](/data/typeorm) |
| SQL dengan Sequelize | `@nestjs/sequelize` | [Sequelize](/data/sequelize) |
| MongoDB dengan Mongoose | `@nestjs/mongoose` | [MongoDB](/data/mongodb) |
| Caching | `@nestjs/cache-manager` | [Caching](/data/caching) |

**Layanan aplikasi**

| Kebutuhan | Package | Bab |
| --- | --- | --- |
| Konfigurasi dan variabel lingkungan | `@nestjs/config` | [Configuration](/application/configuration) |
| Pekerjaan latar belakang (background jobs) | `@nestjs/bullmq` | [Queues](/application/queues) |
| Cron job, interval, dan timeout | `@nestjs/schedule` | [Task scheduling](/application/task-scheduling) |
| Event di dalam proses (in-process) | `@nestjs/event-emitter` | [Events](/application/events) |
| Panggilan ke API HTTP lainnya | `@nestjs/http-client` | [HTTP client](/application/http-client) |
| Email dari templat, melalui SMTP atau API email | `@nestjs/mail` | [Mail](/application/mail) |
| File di folder lokal, S3, atau penyimpanan kompatibel S3, dengan URL bertanda tangan | `@nestjs/storage` | [File storage](/application/file-storage) |
| Terjemahan | `@nestjs/i18n` | [Internationalization](/application/i18n) |
| File statis | `@nestjs/serve-static` | [Serve static](/recipes/serve-static) |
| Command, query, dan event yang dipisahkan | `@nestjs/cqrs` | [CQRS](/recipes/cqrs) |

**Keandalan (Reliability)**

| Kebutuhan | Package | Bab |
| --- | --- | --- |
| Retry, timeout, dan circuit breaker | `@nestjs/resilience` | [Resilience](/reliability/resilience) |
| Request yang aman untuk diulang | `@nestjs/idempotency` | [Idempotency keys](/reliability/idempotency) |
| Pesan yang dikirim dalam transaksi yang sama dengan data | `@nestjs/outbox` | [Transactional outbox](/reliability/outbox) |
| Proses jangka panjang yang bertahan saat restart | `@nestjs/workflows` | [Durable workflows](/reliability/workflows) |
| Satu instance dalam satu waktu yang mengerjakan suatu tugas | `@nestjs/locks` | [Distributed locks](/reliability/locks) |
| Webhooks: ditandatangani dan dicoba ulang saat Anda mengirimkannya, diverifikasi saat Anda menerimanya | `@nestjs/webhooks` | [Webhooks](/http/webhooks) |
| Pemeriksaan kesehatan (health check) | `@nestjs/terminus` | [Health checks](/reliability/terminus) |

**API dan transport**

| Kebutuhan | Package | Bab |
| --- | --- | --- |
| Dokumen OpenAPI dan Swagger UI | `@nestjs/swagger` | [OpenAPI](/openapi/introduction) |
| GraphQL, dengan Apollo atau Mercurius | `@nestjs/graphql` | [GraphQL](/graphql/quick-start) |
| WebSockets, dengan Socket.IO atau `ws` | `@nestjs/websockets` | [Gateways](/websockets/gateways) |
| Transport Redis, MQTT, NATS, RabbitMQ, Kafka, dan gRPC | `@nestjs/microservices` | [Microservices](/microservices/basics) |
| Server MCP untuk asisten AI | `@nestjs/mcp` | [MCP](/mcp/overview) |

**AI**

| Kebutuhan | Package | Bab |
| --- | --- | --- |
| Model bahasa, agent yang memanggil provider Anda sebagai alat (tool), dan embedding | `@nestjs/ai` | [AI](/ai/overview) |

**Observabilitas dan operasi**

| Kebutuhan | Package | Bab |
| --- | --- | --- |
| Tracing, pemantauan error, dan log, dengan NestJS Observe | `@nestjs/observe` | [Observability](/observability/overview) |
| Grafik langsung (live graph) dari module, provider, dan route | `@nestjs/devtools-integration` | [Devtools](/devtools/overview) |
| Deployment ke AWS dengan Mau | `@nestjs/mau` | [Deployment](/deployment) |

**Tooling**

| Kebutuhan | Package | Bab |
| --- | --- | --- |
| Menghasilkan proyek, module, resource, dan library | `@nestjs/cli` | [CLI](/cli/overview) |
| Unit test dan end-to-end test yang mengganti provider | `@nestjs/testing` | [Testing](/fundamentals/testing) |

#### Bekerja dengan apa yang sudah Anda gunakan

Fitur-fitur bawaan ini terhubung ke layanan dan library yang sudah dijalankan tim Anda:

- **Database Anda.** Package pihak pertama mengintegrasikan Drizzle, TypeORM, Sequelize, dan Mongoose, serta [Prisma](/data/prisma) dan [MikroORM](/data/mikroorm) memiliki integrasi tersendiri, sehingga Anda bekerja dengan ORM yang sudah dikenal tim Anda. [Data](/data/overview) membandingkan semuanya.
- **Infrastruktur Anda.** Pekerjaan latar belakang berjalan di Redis melalui BullMQ. Email dikirim melalui SMTP atau API penyedia email, dan file disimpan di folder lokal atau bucket seperti S3 atau R2.
- **Penyedia model apa pun.** `@nestjs/ai` dibangun di atas AI SDK, sehingga bekerja dengan package provider dari model yang Anda gunakan, seperti `@ai-sdk/anthropic` atau `@ai-sdk/openai`.
- **Frontend Anda.** Nest membangun backend untuk aplikasi web maupun seluler. Nest merender halaman di sisi server dengan [Model-View-Controller](/http/mvc), dan frontend terpisah seperti [Next.js](/recipes/nextjs) dapat berbagi tipe dengan API.

#### Pertanyaan umum

##### Apa arti batteries-included?

Framework batteries-included menyertakan, selain routing, bagian-bagian yang dibutuhkan sebagian besar aplikasi: sign-in, izin (permission), akses data, konfigurasi, pekerjaan latar belakang, email, dan pengujian, yang dikelola oleh satu tim dan dibangun untuk bekerja sama. Framework minimal, seperti Express, menyerahkan setiap pilihan tersebut kepada Anda. Nest mengambil pendekatan batteries-included, dan menjaga setiap fitur bawaan tetap menjadi package opsional.

##### Apakah NestJS batteries-included?

Ya. Selain routing, validasi, dan dependency injection di bagian inti (core), tim Nest mengelola package yang tercantum di halaman ini, mulai dari autentikasi dan antrean hingga webhooks, workflows, GraphQL, WebSockets, email, dan terjemahan. Nest ditulis dalam TypeScript dan setiap package memiliki tipe (typed), sehingga Nest juga merupakan framework TypeScript yang batteries-included.

##### Apakah Nest memiliki ORM?

Nest memiliki package pihak pertama untuk empat ORM: [Drizzle](/data/drizzle), [TypeORM](/data/typeorm), dan [Sequelize](/data/sequelize) untuk database SQL, serta [Mongoose](/data/mongodb) untuk MongoDB. Masing-masing mendaftarkan koneksi database, serta model atau repository dari ORM tersebut, sebagai provider yang Anda injeksi. Sebagian besar [tutorial](/tutorials/overview) menggunakan Drizzle, dan [Data](/data/overview) membandingkannya.

##### Apakah Nest memiliki autentikasi bawaan?

Ya: [`@nestjs/authentication`](/security/authentication) memasukkan (sign in) pengguna dengan kata sandi, sesi, access dan refresh token, autentikasi dua faktor, magic link, provider OpenID Connect seperti Google, dan API key, tanpa perlu mengonfigurasi strategi Passport. [`@nestjs/authorization`](/security/authorization) memeriksa izin dalam kebijakan (policy).

##### Apakah Nest adalah framework full-stack?

Nest adalah framework backend. Nest dapat merender halaman di sisi server dengan [Model-View-Controller](/http/mvc), tetapi sebagian besar aplikasi memasangkannya dengan frontend terpisah, seperti [Next.js](/recipes/nextjs), aplikasi seluler, atau keduanya.

##### Bagaimana cara menambahkan fitur bawaan (battery)?

Instal package-nya dengan npm dan impor module-nya di `AppModule` Anda, seperti yang ditunjukkan setiap bab. [Langkah pertama](/first-steps) membuat proyeknya, dan [tutorial](/tutorials/overview) menambahkan package yang dibutuhkan aplikasi satu bab demi satu bab.

#### Lihat secara bersamaan

Setiap [tutorial](/tutorials/overview) membangun aplikasi lengkap dari proyek kosong, dan sebagian besar menggabungkan beberapa package ini: misalnya [backend SaaS multi-tenant](/tutorials/multi-tenant-saas) dan [backend e-commerce](/tutorials/ecommerce-backend). Setiap tutorial memiliki repository contoh yang sesuai di GitHub.

Untuk membandingkan Nest dengan framework minimal, lihat [Nest vs Fastify, Express, dan Hono](/faq/nest-vs-fastify-express-hono). Jika Anda berasal dari framework batteries-included lainnya, panduan untuk [Laravel](/migrating/laravel), [Django](/migrating/django), [Spring Boot](/migrating/spring-boot), dan [ASP.NET Core](/migrating/aspnet-core) memetakan konsep-konsepnya ke Nest.
