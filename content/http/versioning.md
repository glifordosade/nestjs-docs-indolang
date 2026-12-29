### Versioning

> info **Petunjuk** Bab ini hanya berlaku untuk aplikasi berbasis HTTP.

Versioning memungkinkan Anda menjalankan **berbagai versi** controller atau route individual dalam aplikasi yang sama. Aplikasi sering berubah, dan Anda sering perlu memperkenalkan perubahan yang merusak kompatibilitas (breaking changes) sambil tetap mendukung versi aplikasi sebelumnya.

Nest mendukung empat jenis versioning:

<table>
  <tr>
    <td><a href='http/versioning#uri-versioning-type'><code>URI Versioning</code></a></td>
    <td>Versi diteruskan di dalam URI dari request (default)</td>
  </tr>
  <tr>
    <td><a href='http/versioning#header-versioning-type'><code>Header Versioning</code></a></td>
    <td>Header request kustom menentukan versi</td>
  </tr>
  <tr>
    <td><a href='http/versioning#media-type-versioning-type'><code>Media Type Versioning</code></a></td>
    <td>Header <code>Accept</code> dari request menentukan versi</td>
  </tr>
  <tr>
    <td><a href='http/versioning#custom-versioning-type'><code>Custom Versioning</code></a></td>
    <td>Aspek apa pun dari request dapat menentukan versi. Anda menyediakan fungsi kustom yang mengekstrak versi tersebut.</td>
  </tr>
</table>

#### Jenis URI Versioning

URI Versioning menggunakan versi yang diteruskan di dalam URI dari request, seperti `https://example.com/v1/route` dan `https://example.com/v2/route`.

> warning **Perhatian** Dengan URI Versioning, versi secara otomatis ditambahkan ke URI setelah <a href="faq/global-prefix">prefix path global</a> (jika ada) dan sebelum path controller atau route mana pun.

Untuk mengaktifkan URI Versioning pada aplikasi Anda, lakukan hal berikut:

```typescript
@@filename(main)
const app = await NestFactory.create(AppModule);
// or "app.enableVersioning()"
app.enableVersioning({
  type: VersioningType.URI,
});
await app.listen(process.env.PORT ?? 3000);
```

> warning **Perhatian** Secara default, versi di dalam URI secara otomatis diberi prefix `v`. Untuk mengubah prefix, atur kunci `prefix` ke nilai yang Anda inginkan, atau atur ke `false` untuk menonaktifkannya.

> info **Petunjuk** Enum `VersioningType` tersedia untuk digunakan pada property `type` dan diimpor dari package `@nestjs/common`.

#### Jenis Header Versioning

Header Versioning menggunakan header request kustom yang ditentukan pengguna yang nilainya menentukan versi yang akan digunakan untuk request tersebut.

Untuk mengaktifkan **Header Versioning** pada aplikasi Anda, lakukan hal berikut:

```typescript
@@filename(main)
const app = await NestFactory.create(AppModule);
app.enableVersioning({
  type: VersioningType.HEADER,
  header: 'Custom-Header',
});
await app.listen(process.env.PORT ?? 3000);
```

Property `header` adalah nama header yang berisi versi dari request.

> info **Petunjuk** Enum `VersioningType` tersedia untuk digunakan pada property `type` dan diimpor dari package `@nestjs/common`.

#### Jenis Media Type Versioning

Media Type Versioning menggunakan header `Accept` dari request untuk menentukan versi.

Di dalam header `Accept`, versi dipisahkan dari media type dengan titik koma (`;`), diikuti oleh pasangan key-value yang merepresentasikan versi yang digunakan untuk request, seperti `Accept: application/json;v=2`. Key diperlakukan sebagai prefix untuk versi, sehingga property `key` harus mencakup key sekaligus pemisahnya.

Untuk mengaktifkan **Media Type Versioning** pada aplikasi Anda, lakukan hal berikut:

```typescript
@@filename(main)
const app = await NestFactory.create(AppModule);
app.enableVersioning({
  type: VersioningType.MEDIA_TYPE,
  key: 'v=',
});
await app.listen(process.env.PORT ?? 3000);
```

Property `key` adalah key dan pemisah dari pasangan key-value yang berisi versi. Untuk `Accept: application/json;v=2`, atur property `key` menjadi `v=`.

> info **Petunjuk** Enum `VersioningType` tersedia untuk digunakan pada property `type` dan diimpor dari package `@nestjs/common`.

#### Tipe Custom Versioning

Custom Versioning menggunakan aspek apa pun dari request untuk menentukan versi (atau beberapa versi). Nest menganalisis request yang masuk dengan fungsi `extractor` yang mengembalikan sebuah string atau array string.

Jika peminta menyertakan beberapa versi, fungsi extractor dapat mengembalikan array string yang diurutkan dari versi tertinggi ke terendah. Versi dicocokkan ke route secara berurutan dari yang tertinggi ke yang terendah.

Jika `extractor` mengembalikan string atau array kosong, tidak ada route berversi yang cocok, sehingga request ke route tersebut menerima status response `404`. Route [`VERSION_NEUTRAL`](/http/versioning#versi-neutral) tetap cocok, begitu juga route yang tidak menentukan versi ketika tidak ada [versi default global](/http/versioning#versi-default-global) yang ditetapkan.

Sebagai contoh, jika request yang masuk menyatakan mendukung versi `1`, `2`, dan `3`, maka `extractor` **harus** mengembalikan `['3', '2', '1']`. Hal ini memastikan bahwa versi route tertinggi yang memungkinkan akan dipilih terlebih dahulu.

Jika versi `['3', '2', '1']` diekstrak, tetapi route yang ada hanya untuk versi `2` dan `1`, maka route yang cocok dengan versi `2` yang dipilih (versi `3` diabaikan).

> warning **Perhatian** Dengan adapter Express dan Node, buat `extractor` Anda mengembalikan satu versi saja (sebuah string, atau array dengan satu elemen). Pemilihan versi tertinggi yang cocok dari array multi-elemen **tidak bekerja secara andal** pada keduanya, karena route yang berbagi path dicoba berdasarkan urutan pendaftaran. Jika Anda membutuhkan perilaku tersebut, gunakan adapter Fastify, yang mendukung baik pemilihan satu versi maupun pemilihan versi tertinggi yang cocok.

Untuk mengaktifkan **Custom Versioning** bagi aplikasi Anda, buat fungsi `extractor` dan teruskan ke `enableVersioning()`:

```typescript
@@filename(main)
// Example extractor that pulls out a list of versions from a custom header and turns it into a sorted array.
// This example uses Fastify, but Express requests can be processed in a similar way.
const extractor = (request: FastifyRequest): string | string[] =>
  [request.headers['custom-versioning-field'] ?? '']
     .flatMap(v => v.split(','))
     .filter(v => !!v)
     .sort()
     .reverse()

const app = await NestFactory.create(AppModule);
app.enableVersioning({
  type: VersioningType.CUSTOM,
  extractor,
});
await app.listen(process.env.PORT ?? 3000);
```

#### Penggunaan

Versioning memungkinkan Anda memberi versi pada controller dan route individual, serta membiarkan sumber daya tertentu dikecualikan dari versioning. Penggunaannya sama terlepas dari tipe versioning yang digunakan aplikasi Anda.

> warning **Perhatian** Jika versioning diaktifkan untuk aplikasi tetapi sebuah controller atau route tidak menentukan versi (dan tidak ada [versi default global](/http/versioning#versi-default-global) yang ditetapkan), controller atau route tersebut berperilaku seperti [`VERSION_NEUTRAL`](/http/versioning#versi-neutral). Dengan URI Versioning, route tersebut hanya dilayani di path tanpa versi (`/cats`, sedangkan `/v1/cats` menerima status response `404`). Dengan tipe versioning lainnya, route tersebut dilayani berapa pun versi yang ada pada request, atau tanpa versi sama sekali. Request yang memuat versi tanpa controller atau route yang sesuai akan menerima status response `404`, begitu juga request tanpa versi ketika hanya controller atau route berversi yang cocok dengan path-nya.

#### Versi controller

Versi dapat diterapkan pada sebuah controller untuk menetapkan versi bagi semua route di dalam controller tersebut.

Untuk menambahkan versi ke controller, lakukan hal berikut:

```typescript
@@filename(cats.controller)
@Controller({
  version: '1',
})
export class CatsControllerV1 {
  @Get('cats')
  findAll(): string {
    return 'This action returns all cats for version 1';
  }
}
@@switch
@Controller({
  version: '1',
})
export class CatsControllerV1 {
  @Get('cats')
  findAll() {
    return 'This action returns all cats for version 1';
  }
}
```

#### Versi route

Versi dapat diterapkan pada route individual. Versi ini akan menimpa versi lain yang memengaruhi route tersebut, seperti versi controller.

Untuk menambahkan versi ke route individual, lakukan hal berikut:

```typescript
@@filename(cats.controller)
import { Controller, Get, Version } from '@nestjs/common';

@Controller()
export class CatsController {
  @Version('1')
  @Get('cats')
  findAllV1(): string {
    return 'This action returns all cats for version 1';
  }

  @Version('2')
  @Get('cats')
  findAllV2(): string {
    return 'This action returns all cats for version 2';
  }
}
@@switch
import { Controller, Get, Version } from '@nestjs/common';

@Controller()
export class CatsController {
  @Version('1')
  @Get('cats')
  findAllV1() {
    return 'This action returns all cats for version 1';
  }

  @Version('2')
  @Get('cats')
  findAllV2() {
    return 'This action returns all cats for version 2';
  }
}
```

#### Beberapa versi

Beberapa versi dapat diterapkan pada sebuah controller atau route. Untuk menggunakan beberapa versi, atur versinya menjadi sebuah array:

```typescript
@@filename(cats.controller)
@Controller({
  version: ['1', '2'],
})
export class CatsController {
  @Get('cats')
  findAll(): string {
    return 'This action returns all cats for version 1 or 2';
  }
}
@@switch
@Controller({
  version: ['1', '2'],
})
export class CatsController {
  @Get('cats')
  findAll() {
    return 'This action returns all cats for version 1 or 2';
  }
}
```

#### Versi "Neutral"

Beberapa controller atau route memiliki perilaku yang sama terlepas dari versinya. Untuk mengakomodasi hal ini, atur versinya ke simbol `VERSION_NEUTRAL`.

Request yang masuk dipetakan ke controller atau route `VERSION_NEUTRAL` berapa pun versi yang ditentukan, termasuk ketika request tidak memuat versi sama sekali.

> warning **Perhatian** Dengan URI Versioning, sumber daya `VERSION_NEUTRAL` tidak memiliki versi di dalam URI-nya.

Untuk menambahkan controller atau route yang netral versi, lakukan hal berikut:

```typescript
@@filename(cats.controller)
import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';

@Controller({
  version: VERSION_NEUTRAL,
})
export class CatsController {
  @Get('cats')
  findAll(): string {
    return 'This action returns all cats regardless of version';
  }
}
@@switch
import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';

@Controller({
  version: VERSION_NEUTRAL,
})
export class CatsController {
  @Get('cats')
  findAll() {
    return 'This action returns all cats regardless of version';
  }
}
```

> warning **Perhatian** Daftarkan controller atau route yang netral versi, atau yang tidak menentukan versi ketika tidak ada [versi default global](/http/versioning#versi-default-global) yang ditetapkan, setelah semua controller atau route berversi yang berbagi path dengannya: cantumkan lebih belakang di dalam array `controllers` milik module, deklarasikan di bawahnya pada controller yang sama, atau tempatkan di dalam module yang didaftarkan setelah module tersebut. Controller milik sebuah module sendiri didaftarkan sebelum controller dari module yang diimpornya, dan module yang diimpor didaftarkan sesuai urutan array `imports`. Dengan adapter Express dan Node serta tipe versioning apa pun selain URI Versioning, route yang berbagi path dicoba berdasarkan urutan pendaftaran, sehingga route netral versi yang didaftarkan lebih dulu juga akan menerima request yang seharusnya ditujukan untuk route berversi.

#### Versi default global

Jika Anda tidak ingin menyertakan versi untuk setiap controller atau route individual, atau Anda ingin versi tertentu menjadi default bagi setiap controller atau route yang tidak menentukannya, atur `defaultVersion` sebagai berikut:

```typescript
@@filename(main)
app.enableVersioning({
  // ...
  defaultVersion: '1',
  // or: defaultVersion: ['1', '2'],
  // or: defaultVersion: VERSION_NEUTRAL,
});
```

#### Versioning middleware

[Middleware](/middleware) juga dapat menggunakan metadata versioning untuk menargetkan versi route tertentu. Untuk melakukannya, atur property `version` di dalam objek route yang diteruskan ke method `MiddlewareConsumer.forRoutes()`:

```typescript
@@filename(app.module)
import { Module, NestModule, MiddlewareConsumer, RequestMethod } from '@nestjs/common';
import { LoggerMiddleware } from './common/middleware/logger.middleware.js';
import { CatsModule } from './cats/cats.module.js';
import { CatsController } from './cats/cats.controller.js';

@Module({
  imports: [CatsModule],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(LoggerMiddleware)
      .forRoutes({ path: 'cats', method: RequestMethod.GET, version: '2' });
  }
}
```

Dengan URI Versioning, kode di atas menerapkan `LoggerMiddleware` hanya ke versi `'2'` dari endpoint `/cats`, karena setiap versi dilayani pada path-nya masing-masing.

> warning **Perhatian** Dengan Header, Media Type, atau Custom Versioning, semua versi dari suatu endpoint berbagi satu path yang sama, sehingga middleware dijalankan untuk request ke setiap versi `/cats`. Untuk menjalankan kode bagi satu versi saja pada tipe versioning tersebut, gunakan guard atau interceptor pada controller atau route handler versi tersebut sebagai gantinya.
