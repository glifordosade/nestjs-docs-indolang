### CQRS

Alur aplikasi [CRUD](https://en.wikipedia.org/wiki/Create,_read,_update_and_delete) (Create, Read, Update and Delete) sederhana dapat dijelaskan sebagai berikut:

1. Lapisan controller menangani request HTTP dan mendelegasikan tugas ke lapisan service.
2. Lapisan service adalah tempat sebagian besar logika bisnis berada.
3. Service menggunakan repository atau DAO untuk mengubah dan menyimpan entity.
4. Entity bertindak sebagai wadah untuk nilai, dengan setter dan getter.

Meskipun pola ini biasanya cukup untuk aplikasi berukuran kecil dan menengah, pola ini mungkin bukan pilihan terbaik untuk aplikasi yang lebih besar dan lebih kompleks. Dalam kasus seperti itu, model **CQRS** (Command and Query Responsibility Segregation) mungkin lebih tepat dan skalabel, bergantung pada kebutuhan aplikasi. Manfaat dari model ini meliputi:

- **Pemisahan tanggung jawab**. Operasi baca dan tulis ditangani oleh model yang terpisah.
- **Skalabilitas**. Operasi baca dan tulis dapat diskalakan secara independen.
- **Fleksibilitas**. Operasi baca dan tulis dapat menggunakan penyimpanan data yang berbeda.
- **Performa**. Setiap penyimpanan data dapat dioptimalkan untuk beban kerjanya (baca atau tulis).

Untuk mendukung model ini, Nest menyediakan [module CQRS](https://github.com/nestjs/cqrs) yang ringan. Bab ini menjelaskan cara menggunakannya.

#### Instalasi

Pertama, instal package yang diperlukan:

```bash
$ npm install --save @nestjs/cqrs
```

Setelah instalasi selesai, buka root module aplikasi Anda (biasanya `AppModule`) dan impor `CqrsModule.forRoot()`:

```typescript
import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

@Module({
  imports: [CqrsModule.forRoot()],
})
export class AppModule {}
```

`forRoot()` menerima objek konfigurasi opsional. Untuk menyediakan opsi secara asinkron (misalnya, dari service konfigurasi), gunakan `CqrsModule.forRootAsync()` sebagai gantinya. Opsi berikut tersedia:

| Atribut                       | Deskripsi                                                                                                                            | Bawaan                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `commandPublisher`            | Publisher yang bertanggung jawab untuk mengirimkan command ke sistem.                                                                | `DefaultCommandPubSub`            |
| `eventPublisher`              | Publisher yang digunakan untuk mempublikasikan event, sehingga dapat disiarkan atau diproses.                                        | `DefaultPubSub`                   |
| `queryPublisher`              | Publisher yang digunakan untuk mempublikasikan query, yang dapat memicu operasi pengambilan data.                                    | `DefaultQueryPubSub`              |
| `unhandledExceptionPublisher` | Publisher yang digunakan untuk mempublikasikan exception yang tidak tertangani ke `UnhandledExceptionBus`.                           | `DefaultUnhandledExceptionPubSub` |
| `eventIdProvider`             | Service yang mengambil ID event unik dari instance event.                                                                            | `DefaultEventIdProvider`          |
| `rethrowUnhandled`            | Menentukan apakah exception yang dilempar oleh event handler dan saga dilempar ulang alih-alih dipublikasikan ke `UnhandledExceptionBus`. | `false`                           |
| `sagaErrorStrategy`           | Tindakan yang dilakukan saga setelah stream-nya melempar error: `'complete'` menghentikannya, `'resubscribe'` berlangganan kembali. | `'complete'`                      |

#### Commands

Commands mengubah state aplikasi. Commands sebaiknya berbasis tugas (task-based) daripada berpusat pada data (data-centric). Saat sebuah command dikirim (dispatch), command tersebut ditangani oleh **command handler** yang sesuai, yang bertanggung jawab memperbarui state aplikasi.

```typescript
@@filename(heroes-game.service)
@Injectable()
export class HeroesGameService {
  constructor(private commandBus: CommandBus) {}

  async killDragon(heroId: string, killDragonDto: KillDragonDto) {
    return this.commandBus.execute(
      new KillDragonCommand(heroId, killDragonDto.dragonId)
    );
  }
}
@@switch
@Injectable()
@Dependencies(CommandBus)
export class HeroesGameService {
  constructor(commandBus) {
    this.commandBus = commandBus;
  }

  async killDragon(heroId, killDragonDto) {
    return this.commandBus.execute(
      new KillDragonCommand(heroId, killDragonDto.dragonId)
    );
  }
}
```

Kode di atas meng-instantiate class `KillDragonCommand` dan meneruskannya ke method `execute()` milik `CommandBus`. Berikut adalah class command tersebut:

```typescript
@@filename(kill-dragon.command)
export class KillDragonCommand extends Command<{
  actionId: string // This type represents the command execution result
}> {
  constructor(
    public readonly heroId: string,
    public readonly dragonId: string,
  ) {
    super();
  }
}
@@switch
export class KillDragonCommand extends Command {
  constructor(heroId, dragonId) {
    super();
    this.heroId = heroId;
    this.dragonId = dragonId;
  }
}
```

Class `KillDragonCommand` meng-extend class `Command`, sebuah utility class yang diekspor dari package `@nestjs/cqrs` yang memungkinkan Anda mendefinisikan tipe kembalian (return type) dari command. Dalam kasus ini, tipe kembaliannya adalah sebuah objek dengan property `actionId`. Setiap kali command `KillDragonCommand` di-dispatch, tipe kembalian dari method `CommandBus#execute()` akan disimpulkan sebagai `Promise<{{ '{' }} actionId: string {{ '}' }}>`. Ini berguna ketika command handler mengembalikan data ke pemanggil.

> info **Petunjuk** Meng-extend class `Command` bersifat opsional. Anda hanya membutuhkannya untuk mendefinisikan tipe kembalian command.

`CommandBus` merepresentasikan sebuah **stream** dari commands. Ia mengirimkan commands ke handler yang tepat. Method `execute()` mengembalikan promise yang akan resolve ke nilai yang dikembalikan oleh handler.

Mari kita buat handler untuk command `KillDragonCommand`.

```typescript
@@filename(kill-dragon.handler)
@CommandHandler(KillDragonCommand)
export class KillDragonHandler implements ICommandHandler<KillDragonCommand> {
  constructor(private repository: HeroesRepository) {}

  async execute(command: KillDragonCommand) {
    const { heroId, dragonId } = command;
    const hero = this.repository.findOneById(+heroId);

    hero.killEnemy(dragonId);
    await this.repository.persist(hero);

    // "ICommandHandler<KillDragonCommand>" forces you to return a value that matches the command's return type
    return {
      actionId: crypto.randomUUID(), // This value will be returned to the caller
    }
  }
}
@@switch
@CommandHandler(KillDragonCommand)
@Dependencies(HeroesRepository)
export class KillDragonHandler {
  constructor(repository) {
    this.repository = repository;
  }

  async execute(command) {
    const { heroId, dragonId } = command;
    const hero = this.repository.findOneById(+heroId);

    hero.killEnemy(dragonId);
    await this.repository.persist(hero);

    // "ICommandHandler<KillDragonCommand>" forces you to return a value that matches the command's return type
    return {
      actionId: crypto.randomUUID(), // This value will be returned to the caller
    }
  }
}
```

Handler ini mengambil entity `Hero` dari repository, memanggil method `killEnemy()` miliknya, lalu menyimpan perubahannya. Class `KillDragonHandler` mengimplementasikan interface `ICommandHandler`, yang mewajibkan adanya method `execute()`. Method `execute()` menerima objek command sebagai argumen.

`ICommandHandler<KillDragonCommand>` mewajibkan `execute()` mengembalikan nilai yang cocok dengan tipe kembalian command (di sini, objek dengan property `actionId`). Ini hanya berlaku untuk commands yang meng-extend class `Command`. Untuk commands lainnya, tipe kembalian tidak dibatasi.

Terakhir, daftarkan `KillDragonHandler` sebagai provider di dalam sebuah module:

```typescript
providers: [KillDragonHandler];
```

#### Queries

Queries mengambil data dari state aplikasi. Queries sebaiknya berpusat pada data (data-centric) daripada berbasis tugas (task-based). Saat sebuah query di-dispatch, query tersebut ditangani oleh **query handler** yang sesuai, yang bertanggung jawab mengambil data tersebut.

`QueryBus` mengikuti pola yang sama seperti `CommandBus`. Query handler mengimplementasikan interface `IQueryHandler` dan diberi anotasi dengan decorator `@QueryHandler()`. Mulailah dengan class query:

```typescript
export class GetHeroQuery extends Query<Hero> {
  constructor(public readonly heroId: string) {
    super();
  }
}
```

Seperti class `Command`, class `Query` adalah utility class yang diekspor dari package `@nestjs/cqrs` yang memungkinkan Anda mendefinisikan tipe kembalian query. Dalam kasus ini, tipe kembaliannya adalah objek `Hero`. Setiap kali query `GetHeroQuery` di-dispatch, tipe kembalian dari method `QueryBus#execute()` akan disimpulkan sebagai `Promise<Hero>`.

Untuk mengambil hero tersebut, buat sebuah query handler:

```typescript
@@filename(get-hero.handler)
@QueryHandler(GetHeroQuery)
export class GetHeroHandler implements IQueryHandler<GetHeroQuery> {
  constructor(private repository: HeroesRepository) {}

  async execute(query: GetHeroQuery) {
    return this.repository.findOneById(query.heroId);
  }
}
@@switch
@QueryHandler(GetHeroQuery)
@Dependencies(HeroesRepository)
export class GetHeroHandler {
  constructor(repository) {
    this.repository = repository;
  }

  async execute(query) {
    return this.repository.findOneById(query.heroId);
  }
}
```

Class `GetHeroHandler` mengimplementasikan interface `IQueryHandler`, yang mewajibkan adanya method `execute()`. Method `execute()` menerima objek query sebagai argumen dan harus mengembalikan data yang cocok dengan tipe kembalian query (dalam kasus ini, objek `Hero`).

Terakhir, daftarkan `GetHeroHandler` sebagai provider di dalam sebuah module:

```typescript
providers: [GetHeroHandler];
```

Untuk men-dispatch query, gunakan `QueryBus`:

```typescript
const hero = await this.queryBus.execute(new GetHeroQuery(heroId)); // "hero" will be auto-inferred as "Hero" type
```

#### Event

Event memberi tahu bagian lain dari aplikasi tentang perubahan pada state aplikasi. Event dikirim oleh **model** atau secara langsung melalui `EventBus`. Ketika sebuah event dikirim, event tersebut ditangani oleh **event handler** yang sesuai, yang dapat, misalnya, memperbarui read model.

Sebagai demonstrasi, mari buat sebuah class event:

```typescript
@@filename(hero-killed-dragon.event)
export class HeroKilledDragonEvent {
  constructor(
    public readonly heroId: string,
    public readonly dragonId: string,
  ) {}
}
@@switch
export class HeroKilledDragonEvent {
  constructor(heroId, dragonId) {
    this.heroId = heroId;
    this.dragonId = dragonId;
  }
}
```

Meskipun Anda dapat mengirim event secara langsung dengan method `EventBus.publish()`, Anda juga dapat mengirimnya dari model. Mari perbarui model `Hero` agar mengirim event `HeroKilledDragonEvent` ketika method `killEnemy()` dipanggil.

```typescript
@@filename(hero.model)
export class Hero extends AggregateRoot {
  constructor(private id: string) {
    super();
  }

  killEnemy(enemyId: string) {
    // Business logic
    this.apply(new HeroKilledDragonEvent(this.id, enemyId));
  }
}
@@switch
export class Hero extends AggregateRoot {
  constructor(id) {
    super();
    this.id = id;
  }

  killEnemy(enemyId) {
    // Business logic
    this.apply(new HeroKilledDragonEvent(this.id, enemyId));
  }
}
```

Method `apply()` mengirimkan event. Method ini menerima objek event sebagai argumen. Namun, model tidak mengetahui keberadaan `EventBus`, sehingga Anda perlu menghubungkan keduanya. Class `EventPublisher` melakukannya:

```typescript
@@filename(kill-dragon.handler)
@CommandHandler(KillDragonCommand)
export class KillDragonHandler implements ICommandHandler<KillDragonCommand> {
  constructor(
    private repository: HeroesRepository,
    private publisher: EventPublisher,
  ) {}

  async execute(command: KillDragonCommand) {
    const { heroId, dragonId } = command;
    const hero = this.publisher.mergeObjectContext(
      await this.repository.findOneById(+heroId),
    );
    hero.killEnemy(dragonId);
    hero.commit();

    return {
      actionId: crypto.randomUUID(),
    };
  }
}
@@switch
@CommandHandler(KillDragonCommand)
@Dependencies(HeroesRepository, EventPublisher)
export class KillDragonHandler {
  constructor(repository, publisher) {
    this.repository = repository;
    this.publisher = publisher;
  }

  async execute(command) {
    const { heroId, dragonId } = command;
    const hero = this.publisher.mergeObjectContext(
      await this.repository.findOneById(+heroId),
    );
    hero.killEnemy(dragonId);
    hero.commit();

    return {
      actionId: crypto.randomUUID(),
    };
  }
}
```

Method `EventPublisher#mergeObjectContext` menggabungkan event publisher ke dalam objek yang diberikan. Objek ini harus mengimplementasikan interface `IAggregateRoot` (atau mewarisi class `AggregateRoot`). Setelah digabungkan, objek dapat mempublikasikan event ke stream event.

Event yang diterapkan dengan `apply()` dimasukkan ke dalam antrean hingga Anda memanggil method `commit()` milik model, yang mengirimkan semua event yang tertunda. Untuk mengirimkan event segera setelah diterapkan, atur property `autoCommit` ke `true`:

```typescript
export class Hero extends AggregateRoot {
  constructor(private id: string) {
    super();
    this.autoCommit = true;
  }
}
```

Untuk menggabungkan event publisher ke dalam sebuah class alih-alih ke dalam objek yang sudah ada, gunakan method `EventPublisher#mergeClassContext`:

```typescript
const HeroModel = this.publisher.mergeClassContext(Hero);
const hero = new HeroModel('id'); // <-- HeroModel is a class
```

Setiap instance dari class `HeroModel` kini dapat mempublikasikan event tanpa memanggil method `mergeObjectContext()`.

Sejak `@nestjs/cqrs` 12.1, `commit()`, `publish()`, dan `publishAll()` milik model mengembalikan apa yang dikembalikan oleh event bus, yaitu apa pun yang dikembalikan oleh event publisher. Publisher in-memory bawaan tidak mengembalikan apa pun karena tidak menunggu event handler. Dengan publisher asinkron, seperti publisher yang menulis ke message broker, `await hero.commit()` akan menunggunya dan melempar error ketika gagal.

Ketiganya juga menerima konteks dispatcher, yang diterima oleh event publisher sebagai pengganti model. Command handler dapat meneruskan transaksinya dengan cara ini, untuk publisher yang menulis melaluinya:

```typescript
await hero.commit({ transaction: tx });
```

`commit()` menghapus event milik model segera setelah menyerahkannya ke event bus, tanpa menunggu publisher, sehingga memanggilnya kembali tidak pernah mempublikasikan event yang sama dua kali. Jika `commit()` yang di-await gagal, lakukan rollback dan jalankan kembali command dengan model yang baru dimuat.

#### Aggregate Root yang Fleksibel

Class `AggregateRoot` adalah base class yang dapat Anda warisi untuk menambahkan kemampuan berbasis event ke model domain Anda. Namun, pendekatan ini mengharuskan entity domain mewarisi `AggregateRoot` secara langsung, yang bisa menjadi keterbatasan jika aplikasi Anda sudah memiliki hierarki pewarisan entity yang mapan (misalnya, base class `Entity` atau base class khusus domain seperti `Monster` atau `Vehicle`).

Untuk fleksibilitas lebih, package `@nestjs/cqrs` mendukung tiga pendekatan untuk mengimplementasikan aggregate root:

**Pendekatan 1: Tradisional (Pewarisan Class)**

Ini adalah pendekatan standar yang ditunjukkan pada contoh sebelumnya. Pendekatan ini bekerja dengan baik untuk skenario sederhana dan proyek greenfield.

```typescript
export class Hero extends AggregateRoot {
  constructor(private id: string) {
    super();
  }

  killEnemy(enemyId: string) {
    this.apply(new HeroKilledDragonEvent(this.id, enemyId));
  }
}
```

**Pendekatan 2: Mixin (Untuk hierarki yang sudah ada)**

Jika Anda sudah memiliki base class dan tidak dapat mewarisi `AggregateRoot` secara langsung, gunakan fungsi mixin `WithAggregateRoot<EventBase, TBase>()`. Fungsi ini menerapkan perilaku aggregate root ke base class mana pun yang sudah ada.

```typescript
@@filename(dragon.model)
abstract class Monster {
  constructor(protected readonly id: string) {}
  abstract roar(): void;
}

export class Dragon extends WithAggregateRoot(Monster) {
  roar(): void {
    console.log('Roarrrr!');
  }

  die(): void {
    this.roar();
    this.apply(new DragonDiedEvent(this.id)); // Provided by the mixin
  }
}
@@switch
class Monster {
  constructor(id) {
    this.id = id;
  }
}

export class Dragon extends WithAggregateRoot(Monster) {
  roar() {
    console.log('Roarrrr!');
  }

  die() {
    this.roar();
    this.apply(new DragonDiedEvent(this.id));
  }
}
```

**Pendekatan 3: Implementasi Kustom**

Untuk kontrol maksimal, atau agar lapisan domain Anda sepenuhnya tidak bergantung pada framework, implementasikan interface `IAggregateRoot` secara langsung:

```typescript
export class CustomEntity implements IAggregateRoot {
  autoCommit = false;
  private events: IEvent[] = [];

  getUncommittedEvents() {
    return this.events;
  }

  publish(event: IEvent, dispatcherContext?: unknown) {
    // custom logic
  }

  publishAll(events: IEvent[], dispatcherContext?: unknown) {
    // custom logic
  }

  commit(dispatcherContext?: unknown) {
    // custom logic, such as:
    // return this.publishAll(this.events.splice(0), dispatcherContext);
  }

  uncommit() {
    // custom logic
  }

  apply(event: IEvent) {
    this.events.push(event);
  }

  loadFromHistory(history: IEvent[]) {
    // custom logic
  }
}
```

Ketiga pendekatan bekerja dengan `EventPublisher`, yang menerima objek apa pun yang mengimplementasikan interface `IAggregateRoot`. Sejak `@nestjs/cqrs` 12.1, `mergeObjectContext()` dan `mergeClassContext()` memberikan model method `publish()` dan `publishAll()` yang meneruskan konteks dispatcher ke event bus dan mengembalikan hasilnya. Method `commit()` kustom mendukung konteks dispatcher dengan meneruskannya ke `publishAll()`. Parameternya bersifat opsional: implementasi tanpanya, yang method-nya tidak mengembalikan apa pun, tetap memenuhi interface tersebut.

#### Penerbitan event secara manual

Untuk menerbitkan sebuah event tanpa melalui model, panggil method `EventBus#publish()` secara langsung:

```typescript
this.eventBus.publish(new HeroKilledDragonEvent(heroId, dragonId));
```

> info **Petunjuk** `EventBus` adalah sebuah class yang dapat di-inject.

Setiap event dapat memiliki beberapa **event handler**.

```typescript
@@filename(hero-killed-dragon.handler)
@EventsHandler(HeroKilledDragonEvent)
export class HeroKilledDragonHandler implements IEventHandler<HeroKilledDragonEvent> {
  constructor(private repository: HeroesRepository) {}

  handle(event: HeroKilledDragonEvent) {
    // Business logic
  }
}
```

> info **Petunjuk** Event handler berjalan di luar konteks HTTP request tradisional:
>
> - Error yang dilempar di dalam command handler tetap dapat ditangkap oleh [exception filter](/exception-filters) bawaan.
> - Error yang dilempar di dalam event handler tidak dapat ditangkap oleh exception filter, sehingga Anda harus menanganinya sendiri: dengan blok `try/catch`, dengan [saga](/recipes/cqrs#saga) yang memicu event kompensasi, atau dengan pendekatan lain pilihan Anda.
> - Nilai yang dikembalikan oleh command handler tetap dapat dikirim kembali ke client dalam HTTP response.
> - Event handler tidak dapat mengirim HTTP response. Untuk mengirim informasi ke client, gunakan [WebSockets](/websockets/gateways), [server-sent events](/http/server-sent-events), atau mekanisme lain.

Seperti halnya command dan query, daftarkan `HeroKilledDragonHandler` sebagai provider di dalam sebuah module:

```typescript
providers: [HeroKilledDragonHandler];
```

#### Saga

Saga adalah proses yang berjalan lama yang mendengarkan event dan dapat memicu command baru. Saga biasanya digunakan untuk mengelola alur kerja yang kompleks. Misalnya, ketika pengguna mendaftar, sebuah saga dapat mendengarkan `UserRegisteredEvent` dan mengirimkan email selamat datang kepada pengguna tersebut.

Satu saga dapat mendengarkan 1..\* event. Dengan library [RxJS](https://github.com/ReactiveX/rxjs), Anda dapat memfilter, memetakan, mencabangkan (fork), dan menggabungkan stream event untuk membangun alur kerja yang canggih. Setiap saga mengembalikan `Observable` yang memancarkan instance command. Setiap command yang dipancarkan kemudian dikirim secara **asynchronous** oleh `CommandBus`.

> info **Petunjuk** Saga berjalan di memori. Untuk proses yang harus bertahan melewati restart, lihat [Durable saga](/recipes/cqrs#durable-saga).

Mari kita buat sebuah saga yang mendengarkan `HeroKilledDragonEvent` dan mengirim command `DropAncientItemCommand`.

```typescript
@@filename(heroes-game.saga)
@Injectable()
export class HeroesGameSagas {
  @Saga()
  dragonKilled = (events$: Observable<any>): Observable<ICommand> => {
    return events$.pipe(
      ofType(HeroKilledDragonEvent),
      map((event) => new DropAncientItemCommand(event.heroId, fakeItemID)),
    );
  }
}
@@switch
@Injectable()
export class HeroesGameSagas {
  @Saga()
  dragonKilled = (events$) => {
    return events$.pipe(
      ofType(HeroKilledDragonEvent),
      map((event) => new DropAncientItemCommand(event.heroId, fakeItemID)),
    );
  }
}
```

> info **Petunjuk** Operator `ofType` dan decorator `@Saga()` diekspor dari package `@nestjs/cqrs`.

Decorator `@Saga()` menandai property tersebut sebagai saga. Argumen `events$` adalah stream `Observable` dari semua event. Operator `ofType` memfilter stream berdasarkan tipe event yang ditentukan, dan operator `map` memetakan setiap event ke instance command baru.

Dalam contoh ini, setiap `HeroKilledDragonEvent` dipetakan ke command `DropAncientItemCommand`, yang kemudian dikirim secara otomatis oleh `CommandBus`.

Seperti halnya query, command, dan event handler, daftarkan `HeroesGameSagas` sebagai provider di dalam sebuah module:

```typescript
providers: [HeroesGameSagas];
```

#### Durable saga

Saga dan event handler berjalan di memori. Jika proses berhenti di antara sebuah event dan command yang dikirim oleh saga, command tersebut tidak pernah dikirim. Saga yang menggabungkan beberapa event, seperti saga yang menunggu pembayaran setelah pesanan dan menyerah setelah satu jam, akan kehilangan event yang telah diterimanya saat terjadi restart. Event yang diterbitkan tepat sebelum transaksi di baliknya di-rollback tetap akan mencapai mereka.

Ketika sebuah proses harus bertahan melewati restart dan deploy, biarkan event memulai dan memberi sinyal kepada [durable workflow](/reliability/workflows) sebagai gantinya. Entry point `@nestjs/workflows/cqrs` memetakan event ke workflow, sehingga kode Anda tetap mengeksekusi command dan menerbitkan event:

```bash
$ npm i --save @nestjs/workflows
```

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { WorkflowsModule } from '@nestjs/workflows';
import { WorkflowsCqrsModule } from '@nestjs/workflows/cqrs';

@Module({
  imports: [CqrsModule.forRoot(), WorkflowsModule.forRoot(), WorkflowsCqrsModule],
  providers: [PlaceOrderHandler, OrderFulfilmentWorkflow],
})
export class AppModule {}
```

Hingga Anda mendaftarkan sebuah store, `WorkflowsModule` menyimpan workflow di memori. Dengan `NODE_ENV=production`, startup justru akan gagal kecuali sebuah store didaftarkan atau `allowInMemoryStorage: true` ditetapkan. Pada PostgreSQL atau MySQL, daftarkan `PostgresWorkflowStore` atau `MySqlWorkflowStore` dari package tersebut sebagai provider, pada database client yang sudah Anda gunakan, seperti yang ditunjukkan pada [Simpan workflow di database Anda](/reliability/workflows#simpan-workflow-di-database-anda): workflow kemudian tersimpan di database Anda, dan proses start serta sinyalnya dapat bergabung dengan transaksi Anda.

`@StartOn()` memulai workflow saat sebuah event diterbitkan, dan `@SignalOn()` membangunkan instance yang sedang menunggu event lain:

```typescript
@@filename(order-fulfilment.workflow)
@Workflow('order-fulfilment')
@StartOn(OrderPlacedEvent, {
  id: (event) => `order-${event.order.id}`,
  input: (event) => event.order,
})
@SignalOn(OrderDeliveredEvent, {
  signal: shipmentDelivered,
  key: (event) => event.delivery.reference,
})
export class OrderFulfilmentWorkflow implements WorkflowRunner<Order, FulfilmentResult> {
  constructor(private readonly commandBus: CommandBus) {}

  async run(ctx: WorkflowContext, order: Order): Promise<FulfilmentResult> {
    const charge = await ctx.step('charge-payment', ({ idempotencyKey }) =>
      this.commandBus.execute(new ChargePaymentCommand(order, idempotencyKey)),
    );

    const delivery = await ctx.waitForSignal('await-delivery', shipmentDelivered, {
      key: order.id,
      timeout: '3d',
    });
    // ...
  }
}
```

Command handler meneruskan transaksinya sebagai argumen kedua dari `publish()`, yaitu konteks dispatcher CQRS. Workflow tersebut kemudian dibuat di dalam transaksi tersebut, sehingga ia ada jika dan hanya jika pesanan berhasil disimpan:

```typescript
@@filename(place-order.handler)
return this.db.transaction(async (tx) => {
  await tx.insert(orders).values(order);
  await this.eventBus.publish(new OrderPlacedEvent(order), { transaction: tx });
  return order;
});
```

Event milik sebuah aggregate berjalan dengan cara yang sama. Mulai `@nestjs/cqrs` 12.1, teruskan transaksi ke `commit()` milik aggregate di dalam callback yang sama, lalu lakukan await terhadapnya: hasilnya akan selesai begitu workflow dimulai dan diberi sinyal.

```typescript
await order.commit({ transaction: tx });
```

State workflow tersimpan di database Anda, sehingga tetap bertahan melewati restart dan deploy. Langkah yang sudah selesai tidak pernah dijalankan ulang, dan langkah tempat proses terhenti akan dijalankan ulang dengan idempotency key yang sama, yang diteruskan oleh command ke penyedia pembayaran. Event yang berulang akan menemukan instance yang dimulai oleh event pertama. Event handler dan saga Anda tetap menerima setiap event, setelah workflow. Lihat [Durable workflow dengan CQRS](/reliability/workflows#dengan-cqrs) untuk jaminan dari setiap cara penerbitan, serta aggregate.

#### Exception yang tidak tertangani

Event handler dieksekusi secara asynchronous, sehingga harus selalu menangani exception dengan benar untuk mencegah aplikasi masuk ke kondisi yang tidak konsisten. Jika sebuah exception tidak ditangani, `EventBus` mencatatnya ke log, membuat objek `UnhandledExceptionInfo`, dan mengirimkannya ke stream `UnhandledExceptionBus`. Hal yang sama berlaku untuk exception yang dilempar oleh saga dan oleh command handler yang mengeksekusi command yang dikirim oleh saga. `UnhandledExceptionBus` adalah sebuah `Observable` yang dapat Anda subscribe untuk memproses exception yang tidak tertangani. Jika opsi `rethrowUnhandled` diatur ke `true`, exception ini akan dilempar ulang alih-alih diterbitkan ke `UnhandledExceptionBus`.

```typescript
private destroy$ = new Subject<void>();

constructor(private unhandledExceptionsBus: UnhandledExceptionBus) {
  this.unhandledExceptionsBus
    .pipe(takeUntil(this.destroy$))
    .subscribe((exceptionInfo) => {
      // Handle exception here
      // e.g. send it to external service, terminate process, or publish a new event
    });
}

onModuleDestroy() {
  this.destroy$.next();
  this.destroy$.complete();
}
```

Untuk menangani tipe exception tertentu saja, gunakan operator `UnhandledExceptionBus.ofType()`, yang memfilter exception dengan `instanceof`:

```typescript
this.unhandledExceptionsBus
  .pipe(
    takeUntil(this.destroy$),
    UnhandledExceptionBus.ofType(TransactionNotAllowedException),
  )
  .subscribe((exceptionInfo) => {
    // Handle exception here
  });
```

Di sini, hanya exception yang merupakan instance dari `TransactionNotAllowedException` yang sampai ke subscriber.

Objek `UnhandledExceptionInfo` berisi property berikut:

```typescript
export interface UnhandledExceptionInfo<
  Cause = IEvent | ICommand,
  Exception = any,
> {
  /**
   * The exception that was thrown.
   */
  exception: Exception;
  /**
   * The cause of the exception (event or command reference).
   */
  cause: Cause;
}
```

Kecuali `rethrowUnhandled` diatur, saga yang stream-nya melempar error akan berhenti secara default: error diterbitkan dan dicatat ke log, dan saga mengabaikan setiap event berikutnya. Untuk melakukan subscribe ulang ke stream saga sebagai gantinya, atur opsi `sagaErrorStrategy` ke `'resubscribe'`:

```typescript
CqrsModule.forRoot({ sagaErrorStrategy: 'resubscribe' });
```

Subscribe ulang pertama terjadi setelah 100 md, dan jeda berlipat ganda pada setiap error hingga maksimal 30 detik. Jeda dimulai lagi dari 100 md ketika sebuah error muncul satu menit atau lebih setelah error sebelumnya; event yang berhasil tidak meresetnya. Event yang diterbitkan saat saga menunggu akan terlewat, dan operator yang memancarkan nilai saat subscription, seperti `startWith`, dijalankan ulang pada setiap subscribe ulang. Dengan `rethrowUnhandled` yang diatur, error akan dilempar ulang dan saga tidak di-subscribe ulang.

Dengan strategi mana pun, event yang masih dalam proses di dalam saga saat terjadi error (misalnya, menunggu di dalam `delay` atau di dalam `mergeMap` yang asynchronous) akan dibuang tanpa dilaporkan. Untuk mencegah satu event bermasalah memengaruhi event lainnya, tangkap error per event di dalam `mergeMap` bagian dalam:

```typescript
@Saga()
dragonKilled = (events$: Observable<any>): Observable<ICommand> => {
  return events$.pipe(
    ofType(HeroKilledDragonEvent),
    mergeMap((event) =>
      of(event).pipe(
        map((event) => new DropAncientItemCommand(event.heroId, fakeItemID)),
        catchError((error) => {
          // Handle the error for this event only
          return EMPTY;
        }),
      ),
    ),
  );
}
```

#### Subscribe ke semua event

`CommandBus`, `QueryBus`, dan `EventBus` semuanya adalah **Observable**. Ini berarti Anda dapat melakukan subscribe ke seluruh stream dan, misalnya, memproses semua event: mencatatnya ke konsol atau menyimpannya ke event store.

```typescript
private destroy$ = new Subject<void>();

constructor(private eventBus: EventBus) {
  this.eventBus
    .pipe(takeUntil(this.destroy$))
    .subscribe((event) => {
      // Save events to database
    });
}

onModuleDestroy() {
  this.destroy$.next();
  this.destroy$.complete();
}
```

#### Request-scoping

Jika Anda berasal dari bahasa pemrograman lain, Anda mungkin terkejut bahwa di Nest, sebagian besar hal dibagikan antar request yang masuk: connection pool ke database, service singleton dengan state global, dan lainnya. Node.js tidak mengikuti model request/response multi-threaded stateless, di mana setiap request diproses oleh thread terpisah. Akibatnya, menggunakan instance singleton adalah **aman** untuk aplikasi Anda.

Namun, ada kasus khusus di mana siklus hidup berbasis request untuk sebuah handler diinginkan, seperti per-request caching pada aplikasi GraphQL, pelacakan request, atau multi-tenancy. Lihat bab [injection scopes](/fundamentals/injection-scopes) untuk mempelajari cara mengontrol scope.

Menggunakan provider request-scoped bersama CQRS bisa menjadi kompleks karena `CommandBus`, `QueryBus`, dan `EventBus` adalah singleton. Package `@nestjs/cqrs` menangani hal ini dengan secara otomatis membuat instance baru dari handler request-scoped untuk setiap command, query, atau event yang diproses.

Untuk membuat sebuah handler menjadi request-scoped, lakukan salah satu dari cara berikut:

1. Bergantung pada provider request-scoped.
2. Atur scope-nya secara eksplisit ke `REQUEST` pada decorator `@CommandHandler()`, `@QueryHandler()`, atau `@EventsHandler()`, seperti yang ditunjukkan:

```typescript
@CommandHandler(KillDragonCommand, {
  scope: Scope.REQUEST,
})
export class KillDragonHandler {
  // Implementation here
}
```

Untuk meng-inject request payload ke dalam provider request-scoped, gunakan decorator `@Inject(REQUEST)` (`REQUEST` diekspor dari `@nestjs/core`). Namun, dalam CQRS, request payload bergantung pada konteksnya: bisa berupa HTTP request, pekerjaan terjadwal (scheduled job), atau operasi lain yang memicu sebuah command.

Payload tersebut harus berupa instance dari `AsyncContext` (diekspor dari `@nestjs/cqrs`) atau dari class yang mewarisinya. Ini bertindak sebagai konteks request dan menyimpan data yang dapat diakses sepanjang lifecycle request.

```typescript
import { AsyncContext } from '@nestjs/cqrs';

export class MyRequest extends AsyncContext {
  constructor(public readonly user: User) {
    super();
  }
}
```

Saat mengeksekusi sebuah command, teruskan konteks request kustom sebagai argumen kedua ke method `CommandBus#execute()`:

```typescript
const myRequest = new MyRequest(user);
await this.commandBus.execute(
  new KillDragonCommand(heroId, killDragonDto.dragonId),
  myRequest,
);
```

Hal ini membuat instance `MyRequest` tersedia sebagai provider `REQUEST` bagi handler terkait:

```typescript
@CommandHandler(KillDragonCommand, {
  scope: Scope.REQUEST,
})
export class KillDragonHandler {
  constructor(
    @Inject(REQUEST) private request: MyRequest, // Inject the request context
  ) {}

  // Handler implementation here
}
```

Query bekerja dengan cara yang sama:

```typescript
const myRequest = new MyRequest(user);
const hero = await this.queryBus.execute(new GetHeroQuery(heroId), myRequest);
```

Dan di dalam query handler:

```typescript
@QueryHandler(GetHeroQuery, {
  scope: Scope.REQUEST,
})
export class GetHeroHandler {
  constructor(
    @Inject(REQUEST) private request: MyRequest, // Inject the request context
  ) {}

  // Handler implementation here
}
```

Untuk event, Anda dapat meneruskan konteks request ke `EventBus#publish()`, tetapi ini kurang umum. Sebagai gantinya, gunakan `EventPublisher` untuk menggabungkan konteks request ke dalam model:

```typescript
const hero = this.publisher.mergeObjectContext(
  await this.repository.findOneById(+heroId),
  this.request, // Inject the request context here
);
```

Event handler request-scoped yang menangani event ini memiliki akses ke konteks request.

Saga selalu berupa singleton karena mengelola proses yang berjalan lama (mendaftarkan saga di dalam provider non-singleton akan melempar exception). Namun, Anda dapat mengambil konteks request dari objek event:

```typescript
@Saga()
dragonKilled = (events$: Observable<any>): Observable<ICommand> => {
  return events$.pipe(
    ofType(HeroKilledDragonEvent),
    map((event) => {
      const request = AsyncContext.of(event); // Retrieve the request context
      const command = new DropAncientItemCommand(event.heroId, fakeItemID);

      AsyncContext.merge(request, command); // Merge the request context into the command
      return command;
    }),
  );
}
```

Sebagai alternatif, panggil method `request.attachTo(command)` untuk melampirkan konteks request ke command.

#### Contoh

Contoh yang berfungsi tersedia di [repository nest-cqrs-example](https://github.com/kamilmysliwiec/nest-cqrs-example).
