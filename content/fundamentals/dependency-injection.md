### Provider kustom

Bab-bab sebelumnya telah membahas berbagai aspek **dependency injection (DI)** dan bagaimana Nest menggunakannya. Salah satu contohnya adalah dependency injection [berbasis constructor](/providers#dependency-injection), yang menginjeksi instance (sering kali service provider) ke dalam class. Dependency injection dibangun ke dalam inti Nest pada tingkat fundamental. Sejauh ini, kita baru mengeksplorasi satu pola utama. Seiring bertambahnya kompleksitas aplikasi Anda, Anda mungkin memerlukan seluruh fitur dari sistem DI, sehingga bab ini akan membahasnya secara lebih mendalam.

#### Dasar-dasar DI

Dependency injection adalah teknik [inversion of control (IoC)](https://en.wikipedia.org/wiki/Inversion_of_control) di mana Anda mendelegasikan instansiasi dependensi ke container IoC (dalam kasus kita, sistem runtime NestJS) alih-alih menginstansiasinya secara imperatif di dalam kode Anda sendiri. Mari kita periksa apa yang terjadi pada contoh dari bab [Providers](/providers) ini.

Pertama, kita mendefinisikan sebuah provider. Decorator `@Injectable()` menandai class `CatsService` sebagai sebuah provider.

```typescript
@@filename(cats.service)
import { Injectable } from '@nestjs/common';
import type { Cat } from './interfaces/cat.interface.js';

@Injectable()
export class CatsService {
  private readonly cats: Cat[] = [];

  findAll(): Cat[] {
    return this.cats;
  }
}
@@switch
import { Injectable } from '@nestjs/common';

@Injectable()
export class CatsService {
  constructor() {
    this.cats = [];
  }

  findAll() {
    return this.cats;
  }
}
```

Kemudian kita meminta Nest untuk menginjeksi provider tersebut ke dalam class controller kita:

```typescript
@@filename(cats.controller)
import { Controller, Get } from '@nestjs/common';
import { CatsService } from './cats.service.js';
import type { Cat } from './interfaces/cat.interface.js';

@Controller('cats')
export class CatsController {
  constructor(private catsService: CatsService) {}

  @Get()
  async findAll(): Promise<Cat[]> {
    return this.catsService.findAll();
  }
}
@@switch
import { Controller, Get, Dependencies } from '@nestjs/common';
import { CatsService } from './cats.service.js';

@Controller('cats')
@Dependencies(CatsService)
export class CatsController {
  constructor(catsService) {
    this.catsService = catsService;
  }

  @Get()
  async findAll() {
    return this.catsService.findAll();
  }
}
```

Terakhir, kita mendaftarkan provider tersebut ke container IoC Nest:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { CatsController } from './cats/cats.controller.js';
import { CatsService } from './cats/cats.service.js';

@Module({
  controllers: [CatsController],
  providers: [CatsService],
})
export class AppModule {}
```

Tiga langkah utama membuat hal ini bekerja:

1. Di dalam `cats.service.ts`, decorator `@Injectable()` mendeklarasikan `CatsService` sebagai class yang dapat dikelola oleh container IoC Nest.
2. Di dalam `cats.controller.ts`, `CatsController` mendeklarasikan dependensi pada token `CatsService` dengan injeksi constructor:

```typescript
  constructor(private catsService: CatsService)
```

3. Di dalam `app.module.ts`, kita mengasosiasikan token `CatsService` dengan class `CatsService` dari berkas `cats.service.ts`. Bagian <a href="/fundamentals/custom-providers#standard-providers">Provider standar</a> di bawah ini menunjukkan secara tepat bagaimana asosiasi ini (yang juga disebut _registrasi_) terjadi.

Ketika container IoC Nest menginstansiasi `CatsController`, ia pertama-tama mencari dependensi yang diperlukan\*. Saat menemukan dependensi `CatsService`, ia mencari token `CatsService`, yang mengembalikan class `CatsService`, sesuai langkah registrasi (#3 di atas). Dengan asumsi scope `SINGLETON` (nilai default), Nest kemudian membuat instance dari `CatsService`, menyimpannya ke dalam cache, dan mengembalikannya, atau, jika instance sudah ada di cache, mengembalikan instance yang sudah ada.

\*Penjelasan ini disederhanakan untuk mengilustrasikan poin utamanya. Pada kenyataannya, menganalisis kode untuk dependensi adalah proses canggih yang terjadi selama proses bootstrap aplikasi. Salah satu sifat utamanya adalah bahwa analisis dependensi (atau "membuat grafik dependensi") bersifat **transitif**: pada contoh di atas, jika `CatsService` sendiri memiliki dependensi, dependensi tersebut juga akan di-resolve. Grafik dependensi memastikan bahwa dependensi di-resolve dalam urutan yang benar, pada dasarnya dari "bawah ke atas" (bottom up). Mekanisme ini membebaskan Anda dari keharusan mengelola grafik dependensi yang kompleks secara manual.

<app-banner-courses></app-banner-courses>

#### Provider standar

Mari kita lihat lebih dekat decorator `@Module()`. Di dalam `app.module`, kita mendeklarasikan:

```typescript
@Module({
  controllers: [CatsController],
  providers: [CatsService],
})
```

Property `providers` menerima array berisi provider. Sejauh ini, kita menyediakan provider tersebut sebagai daftar nama class. Sebenarnya, sintaks `providers: [CatsService]` adalah bentuk singkat dari sintaks yang lebih lengkap:

```typescript
providers: [
  {
    provide: CatsService,
    useClass: CatsService,
  },
];
```

Konstruksi eksplisit ini menunjukkan proses registrasi: ia mengasosiasikan token `CatsService` dengan class `CatsService`. Notasi singkat tersebut merupakan kemudahan untuk kasus penggunaan yang paling umum, di mana token digunakan untuk meminta instance dari class dengan nama yang sama.

#### Provider kustom

Terkadang kebutuhan Anda melampaui apa yang ditawarkan oleh _provider standar_. Misalnya:

- Anda ingin membuat instance kustom alih-alih meminta Nest menginstansiasi (atau mengembalikan instance dari cache) sebuah class.
- Anda ingin menggunakan kembali class yang sudah ada pada dependensi kedua.
- Anda ingin menimpa (override) sebuah class dengan versi mock untuk pengujian.

Nest memungkinkan Anda mendefinisikan provider kustom untuk menangani kasus-kasus ini, dan menawarkan beberapa cara untuk mendefinisikannya. Bagian-bagian berikut akan membahas masing-masing cara tersebut.

> info **Petunjuk** Jika Anda mengalami masalah dalam resolusi dependensi, atur variabel environment `NEST_DEBUG` untuk mendapatkan log resolusi dependensi tambahan saat startup.

#### Provider nilai: `useValue`

Sintaks `useValue` berguna untuk menginjeksi nilai konstan, memasukkan library eksternal ke dalam container Nest, atau mengganti implementasi nyata dengan objek mock. Misalnya, misalkan Anda ingin Nest menggunakan `CatsService` mock untuk tujuan pengujian:

```typescript
import { CatsService } from './cats.service.js';

const mockCatsService = {
  /* mock implementation
  ...
  */
};

@Module({
  imports: [CatsModule],
  providers: [
    {
      provide: CatsService,
      useValue: mockCatsService,
    },
  ],
})
export class AppModule {}
```

Pada contoh ini, token `CatsService` di-resolve ke objek mock `mockCatsService`. `useValue` memerlukan sebuah nilai, dalam hal ini objek literal yang memiliki antarmuka yang sama dengan class `CatsService` yang digantikannya. Karena adanya [structural typing](https://www.typescriptlang.org/docs/handbook/type-compatibility.html) pada TypeScript, Anda dapat menggunakan objek apa pun dengan antarmuka yang kompatibel, termasuk objek literal atau instance class yang dibuat dengan `new`.

#### Token provider non-class

Sejauh ini, kita menggunakan nama class sebagai token provider kita (nilai dari property `provide` pada provider yang tercantum dalam array `providers`). Hal ini sesuai dengan pola standar yang digunakan pada [injeksi berbasis constructor](/providers#dependency-injection), di mana tokennya juga berupa nama class. (Lihat <a href="/fundamentals/custom-providers#di-fundamentals">Dasar-dasar DI</a> untuk penyegaran mengenai token.) Terkadang Anda memerlukan fleksibilitas untuk menggunakan string atau symbol sebagai token DI. Misalnya:

```typescript
import { connection } from './connection.js';

@Module({
  providers: [
    {
      provide: 'CONNECTION',
      useValue: connection,
    },
  ],
})
export class AppModule {}
```

Pada contoh ini, kita mengasosiasikan token bernilai string (`'CONNECTION'`) dengan objek `connection` yang sudah ada dan diimpor dari berkas eksternal.

> warning **Perhatian** Selain string, Anda juga dapat menggunakan [symbol](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol) JavaScript atau [enum](https://www.typescriptlang.org/docs/handbook/enums.html) TypeScript sebagai nilai token.

Pola [injeksi berbasis constructor](/providers#dependency-injection) standar **mewajibkan** dependensi dideklarasikan dengan nama class. Namun, provider kustom `'CONNECTION'` menggunakan token bernilai string. Untuk menginjeksi provider semacam itu, gunakan decorator `@Inject()`, yang menerima satu argumen: token tersebut.

```typescript
@@filename()
@Injectable()
export class CatsRepository {
  constructor(@Inject('CONNECTION') connection: Connection) {}
}
@@switch
@Injectable()
@Dependencies('CONNECTION')
export class CatsRepository {
  constructor(connection) {}
}
```

> info **Petunjuk** Decorator `@Inject()` diimpor dari package `@nestjs/common`.

`@Inject()` tidak terbatas pada parameter constructor: Anda juga dapat menerapkannya pada property class. Lihat [injeksi berbasis property](/providers#property-based-injection) untuk mengetahui kapan hal tersebut berguna.

Contoh-contoh di atas menggunakan string `'CONNECTION'` secara langsung sebagai ilustrasi. Untuk organisasi kode yang bersih, definisikan token di berkas terpisah, seperti `constants.ts`, lalu impor di tempat yang dibutuhkan, seperti halnya saat menggunakan symbol atau enum.

#### Interface dan abstract class

Tipe dan interface TypeScript dihapus selama kompilasi, sehingga Nest tidak dapat mereferensikannya saat runtime. Sebuah interface dapat mendeskripsikan bentuk suatu dependensi, tetapi tidak dapat berfungsi sebagai token DI dengan sendirinya.

Karena Nest me-resolve provider berdasarkan token runtime, gunakan token string atau `Symbol` saat mendaftarkan provider untuk sebuah interface:

```typescript
export interface LoggerService {
  log(message: string): void;
}

export const LOGGER_SERVICE = Symbol('LOGGER_SERVICE');

@Injectable()
export class PinoLoggerService implements LoggerService {
  log(message: string) {
    // implementation details
  }
}

@Module({
  providers: [
    {
      provide: LOGGER_SERVICE,
      useClass: PinoLoggerService,
    },
  ],
})
export class AppModule {}
```

Untuk menginjeksi provider ini, teruskan token tersebut ke decorator `@Inject()`:

```typescript
@Injectable()
export class CatsService {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: LoggerService,
  ) {}
}
```

Berbeda dengan interface, abstract class tetap ada saat runtime. Anda dapat menggunakan abstract class baik sebagai kontrak TypeScript maupun sebagai token DI:

```typescript
export abstract class LoggerService {
  abstract log(message: string): void;
}

@Injectable()
export class PinoLoggerService implements LoggerService {
  log(message: string) {
    // implementation details
  }
}

@Module({
  providers: [
    {
      provide: LoggerService,
      useClass: PinoLoggerService,
    },
  ],
})
export class AppModule {}
```

Dengan token abstract class, injeksi berbasis constructor menggunakan tipe abstract class secara langsung dan tidak memerlukan `@Inject()`:

```typescript
@Injectable()
export class CatsService {
  constructor(private readonly logger: LoggerService) {}
}
```

Gunakan token string atau `Symbol` saat token DI runtime harus dipisahkan dari sebuah class. Token `Symbol` sangat berguna untuk library dan aplikasi yang lebih besar: setiap symbol memiliki identitas runtime yang unik, sehingga menghindari benturan yang tidak disengaja yang dapat terjadi ketika provider yang tidak saling terkait menggunakan token string yang sama. Saat menggunakan token symbol, ekspor symbol tersebut dari berkas bersama dan gunakan kembali instance symbol yang sama di mana pun provider didaftarkan dan diinjeksi. Gunakan abstract class saat satu artefak harus bertindak sebagai kontrak sekaligus token runtime, dan Anda lebih memilih injeksi constructor yang lebih sederhana. Interface biasa tetap menjadi pilihan yang baik saat tipe tersebut hanya digunakan untuk pemeriksaan waktu kompilasi dan tidak memerlukan token DI.

#### Provider class: `useClass`

Sintaks `useClass` memungkinkan Anda menentukan secara dinamis class mana yang akan di-resolve oleh suatu token. Misalnya, misalkan kita memiliki class `ConfigService` abstrak (atau default), dan kita ingin Nest menyediakan implementasi service konfigurasi yang berbeda bergantung pada environment saat ini. Kode berikut mengimplementasikan strategi tersebut:

```typescript
const configServiceProvider = {
  provide: ConfigService,
  useClass:
    process.env.NODE_ENV === 'development'
      ? DevelopmentConfigService
      : ProductionConfigService,
};

@Module({
  providers: [configServiceProvider],
})
export class AppModule {}
```

Ada dua detail pada contoh ini yang patut diperhatikan. Pertama, kita mendefinisikan `configServiceProvider` sebagai objek literal, lalu meneruskannya ke dalam property `providers` pada decorator module. Ini hanyalah soal organisasi kode; secara fungsional setara dengan contoh-contoh yang digunakan sejauh ini dalam bab ini.

Kedua, kita menggunakan nama class `ConfigService` sebagai token. Untuk setiap class yang bergantung pada `ConfigService`, Nest akan menginjeksi instance dari class yang disediakan (`DevelopmentConfigService` atau `ProductionConfigService`), menimpa implementasi default mana pun yang mungkin telah dideklarasikan di tempat lain (misalnya, `ConfigService` yang dideklarasikan dengan decorator `@Injectable()`).

#### Provider factory: `useFactory`

Sintaks `useFactory` memungkinkan Anda membuat provider secara **dinamis**. Nilai provider adalah apa pun yang dikembalikan oleh fungsi factory. Fungsi factory dapat sesederhana atau sekompleks yang diperlukan. Factory yang sederhana mungkin tidak bergantung pada provider lain mana pun. Factory yang lebih kompleks dapat menginjeksi provider yang dibutuhkannya untuk menghitung hasilnya. Untuk kasus kedua, sintaks provider factory memiliki sepasang mekanisme terkait:

1. Fungsi factory dapat menerima argumen (opsional).
2. Property `inject` (opsional) menerima array berisi provider yang di-resolve oleh Nest dan diteruskan sebagai argumen ke fungsi factory selama instansiasi. Provider ini juga dapat ditandai sebagai opsional. Kedua daftar tersebut saling berkorelasi: Nest meneruskan instance dari daftar `inject` ke fungsi factory sebagai argumen, dalam urutan yang sama. Contoh di bawah ini mendemonstrasikan hal tersebut.

```typescript
@@filename()
const connectionProvider = {
  provide: 'CONNECTION',
  useFactory: (optionsProvider: MyOptionsProvider, optionalProvider?: string) => {
    const options = optionsProvider.get();
    return new DatabaseConnection(options);
  },
  inject: [MyOptionsProvider, { token: 'SomeOptionalProvider', optional: true }],
  //       \______________/             \__________________/
  //        This provider                The provider with this token
  //        is mandatory.                can resolve to `undefined`.
};

@Module({
  providers: [
    connectionProvider,
    MyOptionsProvider, // class-based provider
    // { provide: 'SomeOptionalProvider', useValue: 'anything' },
  ],
})
export class AppModule {}
@@switch
const connectionProvider = {
  provide: 'CONNECTION',
  useFactory: (optionsProvider, optionalProvider) => {
    const options = optionsProvider.get();
    return new DatabaseConnection(options);
  },
  inject: [MyOptionsProvider, { token: 'SomeOptionalProvider', optional: true }],
  //       \______________/            \__________________/
  //        This provider               The provider with this token
  //        is mandatory.               can resolve to `undefined`.
};

@Module({
  providers: [
    connectionProvider,
    MyOptionsProvider, // class-based provider
    // { provide: 'SomeOptionalProvider', useValue: 'anything' },
  ],
})
export class AppModule {}
```

#### Provider alias: `useExisting`

Sintaks `useExisting` memungkinkan Anda membuat alias untuk provider yang sudah ada, sehingga memberi Anda dua cara untuk mengakses provider yang sama. Pada contoh di bawah ini, token (berbasis string) `'AliasedLoggerService'` adalah alias untuk token (berbasis class) `LoggerService`. Asumsikan kita memiliki dua dependensi berbeda, satu pada `'AliasedLoggerService'` dan satu pada `LoggerService`. Jika kedua dependensi ditentukan dengan scope `SINGLETON`, keduanya akan di-resolve ke instance yang sama.

```typescript
@Injectable()
class LoggerService {
  /* implementation details */
}

const loggerAliasProvider = {
  provide: 'AliasedLoggerService',
  useExisting: LoggerService,
};

@Module({
  providers: [LoggerService, loggerAliasProvider],
})
export class AppModule {}
```

#### Provider berbasis non-service

Provider sering kali menyediakan service, tetapi tidak terbatas pada itu saja. Sebuah provider dapat menyediakan nilai **apa pun**. Misalnya, sebuah provider dapat menyediakan objek konfigurasi berdasarkan environment saat ini:

```typescript
const configFactory = {
  provide: 'CONFIG',
  useFactory: () => {
    return process.env.NODE_ENV === 'development' ? devConfig : prodConfig;
  },
};

@Module({
  providers: [configFactory],
})
export class AppModule {}
```

#### Ekspor provider kustom

Seperti provider lainnya, provider kustom memiliki cakupan (scope) pada module yang mendeklarasikannya. Untuk membuatnya terlihat oleh module lain, Anda harus mengekspornya, baik menggunakan tokennya maupun objek provider lengkapnya.

Contoh berikut mengekspor provider berdasarkan tokennya:

```typescript
@@filename()
const connectionFactory = {
  provide: 'CONNECTION',
  useFactory: (optionsProvider: OptionsProvider) => {
    const options = optionsProvider.get();
    return new DatabaseConnection(options);
  },
  inject: [OptionsProvider],
};

@Module({
  providers: [connectionFactory],
  exports: ['CONNECTION'],
})
export class AppModule {}
@@switch
const connectionFactory = {
  provide: 'CONNECTION',
  useFactory: (optionsProvider) => {
    const options = optionsProvider.get();
    return new DatabaseConnection(options);
  },
  inject: [OptionsProvider],
};

@Module({
  providers: [connectionFactory],
  exports: ['CONNECTION'],
})
export class AppModule {}
```

Alternatifnya, ekspor objek provider lengkapnya:

```typescript
@@filename()
const connectionFactory = {
  provide: 'CONNECTION',
  useFactory: (optionsProvider: OptionsProvider) => {
    const options = optionsProvider.get();
    return new DatabaseConnection(options);
  },
  inject: [OptionsProvider],
};

@Module({
  providers: [connectionFactory],
  exports: [connectionFactory],
})
export class AppModule {}
@@switch
const connectionFactory = {
  provide: 'CONNECTION',
  useFactory: (optionsProvider) => {
    const options = optionsProvider.get();
    return new DatabaseConnection(options);
  },
  inject: [OptionsProvider],
};

@Module({
  providers: [connectionFactory],
  exports: [connectionFactory],
})
export class AppModule {}
```
