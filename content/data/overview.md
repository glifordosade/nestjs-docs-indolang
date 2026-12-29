### Ikhtisar

Nest bersifat database-agnostic, sehingga Anda dapat mengintegrasikannya dengan database SQL maupun NoSQL apa pun. Pada tingkat paling dasar, menghubungkan Nest ke database berarti memuat driver Node.js yang sesuai untuk database tersebut, sama seperti yang Anda lakukan dengan [Express](https://expressjs.com/en/guide/database-integration.html) atau Fastify, lalu membuat client tersebut tersedia bagi seluruh aplikasi melalui sebuah [provider](/providers).

Sebagian besar aplikasi bekerja pada tingkat abstraksi yang lebih tinggi, menggunakan ORM atau query builder. Bab-bab dalam kategori ini mencakup integrasi berikut:

- **[TypeORM](/data/typeorm)** (`@nestjs/typeorm`): ORM dengan entity berbasis decorator dan pola repository. Mendukung sebagian besar database SQL serta MongoDB.
- **[Drizzle](/data/drizzle)** (`@nestjs/drizzle`): ORM ringan yang mengutamakan TypeScript. Anda mendeklarasikan tabel dengan fungsi biasa dan menulis query menggunakan query builder bergaya SQL, serta Drizzle menyimpulkan setiap tipe hasil dari schema.
- **[MongoDB](/data/mongodb)** (`@nestjs/mongoose`): schema dan model [Mongoose](https://mongoosejs.com/) untuk MongoDB.
- **[Prisma](/data/prisma)**: ORM yang menghasilkan client yang type-safe dari file schema. Prisma tidak memiliki package khusus Nest: Anda mengekspos client yang dihasilkan melalui sebuah provider.
- **[MikroORM](/data/mikroorm)** (`@mikro-orm/nestjs`, dikelola oleh tim MikroORM): ORM berdasarkan pola Data Mapper, Unit of Work, dan Identity Map.
- **[Sequelize](/data/sequelize)** (`@nestjs/sequelize`): ORM berbasis promise untuk database SQL. Dengan package `sequelize-typescript`, Anda mendeklarasikan model menggunakan decorator.

Tim Nest mengelola package `@nestjs/typeorm`, `@nestjs/drizzle`, `@nestjs/mongoose`, dan `@nestjs/sequelize`. Package tersebut menambahkan fitur khusus Nest, seperti injeksi repository atau model, kemudahan pengujian, dan konfigurasi asinkron.

Anda juga dapat menggunakan library lain secara langsung. Sebagai contoh, lihat cara [membangun module Nest untuk Knex.js](https://dev.to/nestjs/build-a-nestjs-module-for-knex-js-or-other-resource-based-libraries-in-5-minutes-12an). Untuk melakukan cache terhadap hasil query, lihat [Caching](/data/caching).
