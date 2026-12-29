### Layanan discovery

`DiscoveryService`, yang disediakan oleh package `@nestjs/core`, memungkinkan Anda memeriksa dan mengambil provider, controller, beserta metadata-nya secara dinamis di dalam aplikasi NestJS. Hal ini sangat berguna saat membangun plugin, decorator, atau fitur lanjutan yang bergantung pada introspeksi runtime, serta memungkinkan Anda membangun arsitektur modular yang lebih fleksibel dengan perilaku dinamis dan otomatis.

#### Memulai

Sebelum menggunakan `DiscoveryService`, impor `DiscoveryModule` ke dalam module tempat Anda berencana menggunakannya. Langkah ini membuat layanan tersebut tersedia untuk dependency injection:

```typescript
import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { ExampleService } from './example.service.js';

@Module({
  imports: [DiscoveryModule],
  providers: [ExampleService],
})
export class ExampleModule {}
```

Setelah module disiapkan, Anda dapat menginjeksi `DiscoveryService` ke provider mana pun yang memerlukan discovery dinamis:

```typescript
@@filename(example.service)
@Injectable()
export class ExampleService {
  constructor(private readonly discoveryService: DiscoveryService) {}
}
@@switch
@Injectable()
@Dependencies(DiscoveryService)
export class ExampleService {
  constructor(discoveryService) {
    this.discoveryService = discoveryService;
  }
}
```

#### Menemukan provider dan controller

Kemampuan utama `DiscoveryService` adalah mengambil semua provider yang terdaftar di dalam aplikasi, yang berguna untuk memproses provider secara dinamis berdasarkan kondisi tertentu. Potongan kode berikut mengambil semua provider:

```typescript
const providers = this.discoveryService.getProviders();
console.log(providers);
```

Setiap objek yang dikembalikan adalah `InstanceWrapper`, yang menyimpan informasi seperti instance, token, dan class (`metatype`) milik provider. Demikian pula, untuk mengambil semua controller yang terdaftar di dalam aplikasi, gunakan:

```typescript
const controllers = this.discoveryService.getControllers();
console.log(controllers);
```

Hal ini berguna ketika controller perlu diproses secara dinamis, misalnya untuk pelacakan analitik atau mekanisme pendaftaran otomatis.

Kedua method tersebut menerima objek opsi opsional. Berikan array `include` yang berisi class module untuk membatasi discovery hanya pada module-module tersebut:

```typescript
const providers = this.discoveryService.getProviders({
  include: [CatsModule],
});
```

#### Mengekstrak metadata

Selain menemukan provider dan controller, `DiscoveryService` juga mengambil metadata yang melekat pada komponen-komponen ini. Hal ini sangat berharga saat bekerja dengan decorator kustom yang menyimpan metadata saat runtime.

Sebagai contoh, perhatikan decorator kustom yang digunakan untuk menandai provider dengan metadata tertentu:

```typescript
import { DiscoveryService } from '@nestjs/core';

export const FeatureFlag = DiscoveryService.createDecorator();
```

Menerapkan decorator ini pada sebuah layanan akan menyimpan metadata yang nantinya dapat di-query:

```typescript
import { Injectable } from '@nestjs/common';
import { FeatureFlag } from './custom-metadata.decorator.js';

@Injectable()
@FeatureFlag('experimental')
export class CustomService {}
```

Setelah metadata dilampirkan ke provider dengan cara ini, Anda dapat menggunakan `DiscoveryService` untuk memfilter provider berdasarkan metadata yang diberikan. Potongan kode berikut mengambil provider yang ditandai dengan nilai metadata tertentu:

```typescript
const providers = this.discoveryService.getProviders();

const [provider] = providers.filter(
  (item) =>
    this.discoveryService.getMetadataByDecorator(FeatureFlag, item) ===
    'experimental',
);

console.log(
  'Providers with the "experimental" feature flag metadata:',
  provider,
);
```

Decorator yang dibuat dengan `DiscoveryService.createDecorator()` juga mendaftarkan class yang dihiasnya, sehingga Anda dapat mengambil hanya class-class tersebut dengan meneruskan `KEY` milik decorator sebagai opsi `metadataKey`, alih-alih memfilter semua provider sendiri:

```typescript
const providers = this.discoveryService.getProviders({
  metadataKey: FeatureFlag.KEY,
});
```

Decorator yang sama juga dapat diterapkan pada method. Untuk membaca metadata tingkat method, teruskan nama method sebagai argumen ketiga ke `getMetadataByDecorator()`.

#### Kesimpulan

`DiscoveryService` memungkinkan introspeksi runtime pada aplikasi NestJS. Dengan menemukan provider, controller, dan metadata-nya secara dinamis, layanan ini berfungsi sebagai fondasi untuk framework yang dapat diperluas, plugin, dan fitur berbasis otomatisasi, baik saat Anda perlu memindai dan memproses provider, mengekstrak metadata untuk pemrosesan lebih lanjut, maupun membangun arsitektur modular.
