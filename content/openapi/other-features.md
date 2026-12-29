### Fitur lainnya

Halaman ini membahas fitur lainnya dari module Swagger yang mungkin berguna bagi Anda.

#### Prefix global

Untuk mengabaikan prefix global yang ditetapkan melalui `setGlobalPrefix()`, gunakan opsi `ignoreGlobalPrefix`:

```typescript
const document = SwaggerModule.createDocument(app, options, {
  ignoreGlobalPrefix: true,
});
```

#### Parameter global

Untuk mendefinisikan parameter untuk semua route, gunakan `DocumentBuilder`:

```typescript
const config = new DocumentBuilder()
  .addGlobalParameters({
    name: 'tenantId',
    in: 'header',
  })
  // other configurations
  .build();
```

#### Response global

Untuk mendefinisikan response global untuk semua route, gunakan `DocumentBuilder`. Ini berguna untuk menyiapkan response yang konsisten di seluruh endpoint dalam aplikasi Anda, seperti kode error seperti `401 Unauthorized` atau `500 Internal Server Error`.

```typescript
const config = new DocumentBuilder()
  .addGlobalResponse({
    status: 500,
    description: 'Internal server error',
  })
  // other configurations
  .build();
```

#### Banyak spesifikasi

`SwaggerModule` mendukung banyak spesifikasi. Dengan kata lain, Anda dapat menyajikan dokumentasi yang berbeda, dengan UI yang berbeda, pada endpoint yang berbeda.

Untuk mendukung banyak spesifikasi, aplikasi Anda harus ditulis dengan pendekatan modular. Method `createDocument()` menerima argumen ketiga, `extraOptions`, yang merupakan sebuah object dengan property `include`. Property `include` menerima array module.

Siapkan dukungan untuk banyak spesifikasi seperti yang ditunjukkan di bawah ini:

```typescript
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { CatsModule } from './cats/cats.module.js';
import { DogsModule } from './dogs/dogs.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  /**
   * createDocument(application, configurationOptions, extraOptions);
   *
   * createDocument method takes an optional 3rd argument "extraOptions"
   * which is an object with "include" property where you can pass an Array
   * of Modules that you want to include in that Swagger Specification
   * E.g: CatsModule and DogsModule will have two separate Swagger Specifications which
   * will be exposed on two different SwaggerUI with two different endpoints.
   */

  const options = new DocumentBuilder()
    .setTitle('Cats example')
    .setDescription('The cats API description')
    .setVersion('1.0')
    .addTag('cats')
    .build();

  const catDocumentFactory = () =>
    SwaggerModule.createDocument(app, options, {
      include: [CatsModule],
    });
  SwaggerModule.setup('api/cats', app, catDocumentFactory);

  const secondOptions = new DocumentBuilder()
    .setTitle('Dogs example')
    .setDescription('The dogs API description')
    .setVersion('1.0')
    .addTag('dogs')
    .build();

  const dogDocumentFactory = () =>
    SwaggerModule.createDocument(app, secondOptions, {
      include: [DogsModule],
    });
  SwaggerModule.setup('api/dogs', app, dogDocumentFactory);

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Sekarang jalankan server Anda dengan perintah berikut:

```bash
$ npm run start
```

Arahkan ke `http://localhost:3000/api/cats` untuk melihat Swagger UI untuk cats:

<figure><img src="/assets/swagger-cats.png" /></figure>

Selanjutnya, `http://localhost:3000/api/dogs` akan menampilkan Swagger UI untuk dogs:

<figure><img src="/assets/swagger-dogs.png" /></figure>

#### Dropdown di explorer bar

Untuk mencantumkan banyak spesifikasi di menu dropdown pada explorer bar, atur `explorer: true` dan konfigurasikan `swaggerOptions.urls` di `SwaggerCustomOptions` Anda.

> info **Petunjuk** Pastikan `swaggerOptions.urls` mengarah ke format JSON dari dokumen Swagger Anda. Untuk menentukan jalur dokumen JSON, gunakan opsi `jsonDocumentUrl` dari `SwaggerCustomOptions`. Untuk opsi lainnya, lihat [opsi penyiapan](/openapi/introduction#opsi-setup).

Berikut cara memilih banyak spesifikasi dari dropdown di explorer bar:

```typescript
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { CatsModule } from './cats/cats.module.js';
import { DogsModule } from './dogs/dogs.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Main API options
  const options = new DocumentBuilder()
    .setTitle('Multiple Specifications Example')
    .setDescription('Description for multiple specifications')
    .setVersion('1.0')
    .build();

  // Create main API document
  const document = SwaggerModule.createDocument(app, options);

  // Setup main API Swagger UI with dropdown support
  SwaggerModule.setup('api', app, document, {
    explorer: true,
    swaggerOptions: {
      urls: [
        {
          name: '1. API',
          url: 'api/swagger.json',
        },
        {
          name: '2. Cats API',
          url: 'api/cats/swagger.json',
        },
        {
          name: '3. Dogs API',
          url: 'api/dogs/swagger.json',
        },
      ],
    },
    jsonDocumentUrl: '/api/swagger.json',
  });

  // Cats API options
  const catOptions = new DocumentBuilder()
    .setTitle('Cats Example')
    .setDescription('Description for the Cats API')
    .setVersion('1.0')
    .addTag('cats')
    .build();

  // Create Cats API document
  const catDocument = SwaggerModule.createDocument(app, catOptions, {
    include: [CatsModule],
  });

  // Setup Cats API Swagger UI
  SwaggerModule.setup('api/cats', app, catDocument, {
    jsonDocumentUrl: '/api/cats/swagger.json',
  });

  // Dogs API options
  const dogOptions = new DocumentBuilder()
    .setTitle('Dogs Example')
    .setDescription('Description for the Dogs API')
    .setVersion('1.0')
    .addTag('dogs')
    .build();

  // Create Dogs API document
  const dogDocument = SwaggerModule.createDocument(app, dogOptions, {
    include: [DogsModule],
  });

  // Setup Dogs API Swagger UI
  SwaggerModule.setup('api/dogs', app, dogDocument, {
    jsonDocumentUrl: '/api/dogs/swagger.json',
  });

  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();
```

Contoh ini menyiapkan API utama beserta spesifikasi terpisah untuk cats dan dogs, yang masing-masing dapat diakses dari dropdown di explorer bar.
