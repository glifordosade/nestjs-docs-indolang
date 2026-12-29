### Referensi module

Nest menyediakan class `ModuleRef` untuk menavigasi daftar internal provider dan memperoleh referensi ke provider mana pun, menggunakan injection token-nya sebagai kunci pencarian. `ModuleRef` juga memungkinkan Anda membuat instance provider statis maupun scoped secara dinamis. Inject `ModuleRef` ke dalam sebuah class seperti dependency lainnya:

```typescript
@@filename(cats.service)
@Injectable()
export class CatsService {
  constructor(private moduleRef: ModuleRef) {}
}
@@switch
@Injectable()
@Dependencies(ModuleRef)
export class CatsService {
  constructor(moduleRef) {
    this.moduleRef = moduleRef;
  }
}
```

> info **Petunjuk** Class `ModuleRef` diimpor dari package `@nestjs/core`.

#### Mengambil instance

Instance `ModuleRef` (selanjutnya disebut sebagai **referensi module**) memiliki method `get()`. Secara bawaan, method ini menggunakan injection token atau nama class untuk mengembalikan provider, controller, atau injectable (misalnya, guard atau interceptor) yang didaftarkan dan diinstansiasi di dalam *module saat ini*. Jika instance tidak ditemukan, sebuah exception akan dilemparkan.

```typescript
@@filename(cats.service)
@Injectable()
export class CatsService implements OnModuleInit {
  private service: Service;
  constructor(private moduleRef: ModuleRef) {}

  onModuleInit() {
    this.service = this.moduleRef.get(Service);
  }
}
@@switch
@Injectable()
@Dependencies(ModuleRef)
export class CatsService {
  constructor(moduleRef) {
    this.moduleRef = moduleRef;
  }

  onModuleInit() {
    this.service = this.moduleRef.get(Service);
  }
}
```

> warning **Peringatan** Anda tidak dapat mengambil scoped provider (transient atau request-scoped, termasuk provider yang secara implisit bersifat request-scoped melalui dependency-nya) dengan method `get()`. Sebagai gantinya, gunakan teknik yang dijelaskan pada bagian <a href="/fundamentals/module-ref#resolving-scoped-providers">Menyelesaikan scoped provider</a> di bawah ini. Pelajari cara mengontrol scope pada bab [injection scopes](/fundamentals/injection-scopes).

Untuk mengambil provider dari konteks global (misalnya, jika provider didaftarkan di module yang berbeda), teruskan opsi `{{ '{' }} strict: false {{ '}' }}` sebagai argumen kedua ke `get()`.

```typescript
this.moduleRef.get(Service, { strict: false });
```

#### Menyelesaikan scoped provider

Untuk menyelesaikan scoped provider (transient atau request-scoped) secara dinamis, gunakan method `resolve()`, dengan meneruskan injection token provider tersebut sebagai argumen.

```typescript
@@filename(cats.service)
@Injectable()
export class CatsService implements OnModuleInit {
  private transientService: TransientService;
  constructor(private moduleRef: ModuleRef) {}

  async onModuleInit() {
    this.transientService = await this.moduleRef.resolve(TransientService);
  }
}
@@switch
@Injectable()
@Dependencies(ModuleRef)
export class CatsService {
  constructor(moduleRef) {
    this.moduleRef = moduleRef;
  }

  async onModuleInit() {
    this.transientService = await this.moduleRef.resolve(TransientService);
  }
}
```

Method `resolve()` mengembalikan instance unik dari provider tersebut dari **sub-tree DI container**-nya sendiri. Setiap sub-tree memiliki **context identifier** yang unik, sehingga jika Anda memanggil method ini lebih dari sekali dan membandingkan referensi instance-nya, Anda akan melihat bahwa keduanya tidak sama.

```typescript
@@filename(cats.service)
@Injectable()
export class CatsService implements OnModuleInit {
  constructor(private moduleRef: ModuleRef) {}

  async onModuleInit() {
    const transientServices = await Promise.all([
      this.moduleRef.resolve(TransientService),
      this.moduleRef.resolve(TransientService),
    ]);
    console.log(transientServices[0] === transientServices[1]); // false
  }
}
@@switch
@Injectable()
@Dependencies(ModuleRef)
export class CatsService {
  constructor(moduleRef) {
    this.moduleRef = moduleRef;
  }

  async onModuleInit() {
    const transientServices = await Promise.all([
      this.moduleRef.resolve(TransientService),
      this.moduleRef.resolve(TransientService),
    ]);
    console.log(transientServices[0] === transientServices[1]); // false
  }
}
```

Untuk mendapatkan satu instance yang sama di beberapa pemanggilan `resolve()`, dan memastikan semuanya berbagi sub-tree DI container yang sama, teruskan context identifier ke method `resolve()`. Gunakan class `ContextIdFactory` untuk menghasilkan context identifier: method `create()` miliknya mengembalikan identifier unik yang baru.

```typescript
@@filename(cats.service)
@Injectable()
export class CatsService implements OnModuleInit {
  constructor(private moduleRef: ModuleRef) {}

  async onModuleInit() {
    const contextId = ContextIdFactory.create();
    const transientServices = await Promise.all([
      this.moduleRef.resolve(TransientService, contextId),
      this.moduleRef.resolve(TransientService, contextId),
    ]);
    console.log(transientServices[0] === transientServices[1]); // true
  }
}
@@switch
@Injectable()
@Dependencies(ModuleRef)
export class CatsService {
  constructor(moduleRef) {
    this.moduleRef = moduleRef;
  }

  async onModuleInit() {
    const contextId = ContextIdFactory.create();
    const transientServices = await Promise.all([
      this.moduleRef.resolve(TransientService, contextId),
      this.moduleRef.resolve(TransientService, contextId),
    ]);
    console.log(transientServices[0] === transientServices[1]); // true
  }
}
```

> info **Petunjuk** Class `ContextIdFactory` diimpor dari package `@nestjs/core`.

#### Mendaftarkan provider `REQUEST`

Context identifier yang dihasilkan secara manual (dibuat dengan `ContextIdFactory.create()`) merepresentasikan DI sub-tree di mana provider `REQUEST` bernilai `undefined`, karena sub-tree ini tidak diinstansiasi dan dikelola oleh sistem dependency injection Nest.

Untuk mendaftarkan objek `REQUEST` kustom bagi DI sub-tree yang dibuat secara manual, gunakan method `ModuleRef#registerRequestByContextId()`:

```typescript
const contextId = ContextIdFactory.create();
this.moduleRef.registerRequestByContextId(/* YOUR_REQUEST_OBJECT */, contextId);
```

#### Mendapatkan sub-tree saat ini

Sesekali, Anda mungkin ingin menyelesaikan instance dari request-scoped provider di dalam **konteks request**. Misalkan `CatsService` bersifat request-scoped, dan Anda ingin menyelesaikan instance `CatsRepository`, yang juga merupakan request-scoped provider. Untuk berbagi sub-tree DI container yang sama, Anda harus memperoleh context identifier saat ini alih-alih membuat yang baru (misalnya, dengan fungsi `ContextIdFactory.create()`, seperti yang ditunjukkan di atas). Untuk memperoleh context identifier saat ini, mulailah dengan meng-inject objek request menggunakan decorator `@Inject()`:

```typescript
@@filename(cats.service)
@Injectable()
export class CatsService {
  constructor(
    @Inject(REQUEST) private request: Record<string, unknown>,
  ) {}
}
@@switch
@Injectable()
@Dependencies(REQUEST)
export class CatsService {
  constructor(request) {
    this.request = request;
  }
}
```

> info **Petunjuk** Pelajari lebih lanjut tentang request provider pada bagian [Request provider](/fundamentals/injection-scopes#request-provider) di bab injection scopes.

Sekarang gunakan method `getByRequest()` dari class `ContextIdFactory` untuk mendapatkan context identifier yang terkait dengan objek request tersebut, lalu teruskan ke pemanggilan `resolve()`:

```typescript
const contextId = ContextIdFactory.getByRequest(this.request);
const catsRepository = await this.moduleRef.resolve(CatsRepository, contextId);
```

#### Menginstansiasi class kustom secara dinamis

Untuk menginstansiasi class yang **sebelumnya tidak didaftarkan** sebagai **provider** secara dinamis, gunakan method `create()` dari referensi module:

```typescript
@@filename(cats.service)
@Injectable()
export class CatsService implements OnModuleInit {
  private catsFactory: CatsFactory;
  constructor(private moduleRef: ModuleRef) {}

  async onModuleInit() {
    this.catsFactory = await this.moduleRef.create(CatsFactory);
  }
}
@@switch
@Injectable()
@Dependencies(ModuleRef)
export class CatsService {
  constructor(moduleRef) {
    this.moduleRef = moduleRef;
  }

  async onModuleInit() {
    this.catsFactory = await this.moduleRef.create(CatsFactory);
  }
}
```

Teknik ini memungkinkan Anda menginstansiasi class yang berbeda secara kondisional di luar container framework.

<app-banner-observe></app-banner-observe>
