### Events

Package [Event Emitter](https://www.npmjs.com/package/@nestjs/event-emitter) (`@nestjs/event-emitter`) menyediakan implementasi observer yang memungkinkan Anda berlangganan (subscribe) dan mendengarkan event yang terjadi di aplikasi Anda. Event adalah cara yang baik untuk memisahkan (decouple) berbagai bagian aplikasi Anda, karena satu event dapat memiliki beberapa listener yang tidak saling bergantung.

`EventEmitterModule` secara internal menggunakan package [eventemitter2](https://github.com/EventEmitter2/EventEmitter2).

#### Memulai

Pertama, instal package yang diperlukan:

```shell
$ npm i --save @nestjs/event-emitter
```

Setelah instalasi selesai, impor `EventEmitterModule` ke dalam `AppModule` root dan panggil method statis `forRoot()`-nya, seperti ditunjukkan di bawah:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';

@Module({
  imports: [
    EventEmitterModule.forRoot()
  ],
})
export class AppModule {}
```

Pemanggilan `.forRoot()` menginisialisasi event emitter dan mendaftarkan setiap event listener deklaratif yang ada di aplikasi Anda. Pendaftaran terjadi pada lifecycle hook `onApplicationBootstrap`, yang memastikan bahwa semua module telah dimuat dan mendeklarasikan event listener-nya. Module ini didaftarkan sebagai [global module](/modules#global-module) secara default, sehingga Anda dapat menginjeksi event emitter di mana saja tanpa mengimpor `EventEmitterModule` lagi. Untuk mengubahnya, atur opsi `global` ke `false`.

Untuk mengonfigurasi instance `EventEmitter2` yang mendasarinya, berikan objek konfigurasi ke method `.forRoot()`, sebagai berikut:

```typescript
EventEmitterModule.forRoot({
  // set this to `true` to use wildcards
  wildcard: false,
  // the delimiter used to segment namespaces
  delimiter: '.',
  // set this to `true` if you want to emit the newListener event
  newListener: false,
  // set this to `true` if you want to emit the removeListener event
  removeListener: false,
  // the maximum amount of listeners that can be assigned to an event
  maxListeners: 10,
  // show event name in memory leak message when more than maximum amount of listeners is assigned
  verboseMemoryLeak: false,
  // disable throwing uncaughtException if an error event is emitted and it has no listeners
  ignoreErrors: false,
});
```

#### Mengirim event

Untuk mengirim (dispatch, yaitu memicu) sebuah event, pertama injeksikan `EventEmitter2` melalui constructor:

```typescript
constructor(private eventEmitter: EventEmitter2) {}
```

> info **Petunjuk** Impor `EventEmitter2` dari package `@nestjs/event-emitter`.

Lalu gunakan di dalam class sebagai berikut:

```typescript
this.eventEmitter.emit(
  'order.created',
  new OrderCreatedEvent({
    orderId: 1,
    payload: {},
  }),
);
```

#### Mendengarkan event

Untuk mendeklarasikan event listener, hiasi method yang menangani event dengan decorator `@OnEvent()`, sebagai berikut:

```typescript
@OnEvent('order.created')
handleOrderCreatedEvent(payload: OrderCreatedEvent) {
  // handle and process "OrderCreatedEvent" event
}
```

> info **Petunjuk** Jika sebuah event listener milik provider yang [request-scoped](/fundamentals/injection-scopes), Nest membuat instance baru dari provider tersebut untuk setiap event yang ditanganinya. Payload event menggantikan posisi objek request, sehingga menginjeksi `REQUEST` pada provider tersebut memberi Anda payload. Jika payload yang Anda emit adalah objek request masuk itu sendiri (atau membawa context ID-nya), atur opsi `inheritRequestContextId` pada `forRoot()` ke `true` agar listener menggunakan kembali DI sub-tree dari request tersebut alih-alih membuat yang baru.

Argumen pertama dapat berupa `string` atau `symbol` untuk event emitter sederhana, dan `string | symbol | Array<string | symbol>` untuk wildcard emitter.

Argumen kedua yang bersifat opsional adalah objek opsi listener:

```typescript
export type OnEventOptions = OnOptions & {
  /**
   * If "true", prepends (instead of appends) the given listener to the array of listeners.
   *
   * @see https://github.com/EventEmitter2/EventEmitter2#emitterprependlistenerevent-listener-options
   *
   * @default false
   */
  prependListener?: boolean;

  /**
   * If "true", errors thrown by the onEvent callback are logged instead of rethrown. If "false", they are rethrown.
   *
   * @default true
   */
  suppressErrors?: boolean;

  /**
   * Registration priority. Higher values run first. Listeners that omit this option use `0`, so a positive priority runs before them and a negative one after them. Listeners with the same priority keep discovery order (reverse discovery order for `prependListener: true` listeners).
   *
   * @default 0
   */
  priority?: number;
};
```

> info **Petunjuk** Untuk mempelajari lebih lanjut tentang objek `OnOptions`, lihat [dokumentasi `eventemitter2`](https://github.com/EventEmitter2/EventEmitter2#emitteronevent-listener-options-objectboolean).

Misalnya, listener berikut berjalan secara asinkron:

```typescript
@OnEvent('order.created', { async: true })
handleOrderCreatedEvent(payload: OrderCreatedEvent) {
  // handle and process "OrderCreatedEvent" event
}
```

Untuk menggunakan namespace dan wildcard, berikan opsi `wildcard` ke method `EventEmitterModule#forRoot()`. Saat namespace dan wildcard diaktifkan, event dapat berupa string yang dipisahkan delimiter (`foo.bar`) atau array (`['foo', 'bar']`). Anda dapat mengonfigurasi delimiter dengan opsi `delimiter`. Dengan namespace aktif, Anda dapat berlangganan event menggunakan wildcard:

```typescript
@OnEvent('order.*')
handleOrderEvents(payload: OrderCreatedEvent | OrderRemovedEvent | OrderUpdatedEvent) {
  // handle and process an event
}
```

Satu wildcard cocok dengan tepat satu segmen. Misalnya, `order.*` cocok dengan event `order.created` dan `order.shipped`, tetapi tidak dengan `order.delayed.out_of_stock`. Untuk mendengarkan event semacam itu, gunakan pola wildcard multi-level (yaitu `**`), yang dijelaskan dalam [dokumentasi EventEmitter2 tentang wildcard multi-level](https://github.com/EventEmitter2/EventEmitter2#multi-level-wildcards).

Dengan pola ini, Anda dapat, misalnya, membuat event listener yang menangkap semua event:

```typescript
@OnEvent('**')
handleEverything(payload: any) {
  // handle and process an event
}
```

> info **Petunjuk** Class `EventEmitter2` menyediakan beberapa method berguna untuk berinteraksi dengan event, seperti `waitFor()` dan `onAny()`. Lihat [dokumentasi EventEmitter2](https://github.com/EventEmitter2/EventEmitter2) untuk detailnya.

#### Prioritas listener

Berikan `priority` pada opsi `@OnEvent()` untuk memilih urutan pemanggilan listener dari event yang sama. Nest mengumpulkan setiap listener `@OnEvent`, mengurutkannya berdasarkan prioritas (tertinggi lebih dulu), dan baru kemudian mendaftarkannya. Listener yang tidak menyertakan `priority` menggunakan `0`: prioritas positif berjalan sebelum mereka, dan prioritas negatif setelah mereka. `Infinity` dan `-Infinity` diperbolehkan, dan `NaN` kembali ke `0`.

```typescript
@OnEvent('order.created', { priority: 10 })
checkInventory(payload: OrderCreatedEvent) {
  // runs first
}

@OnEvent('order.created')
notifyWarehouse(payload: OrderCreatedEvent) {
  // priority 0, runs after the check
}

@OnEvent('order.created', { priority: -5 })
recordAnalytics(payload: OrderCreatedEvent) {
  // runs last
}
```

Listener dengan `prependListener: true` tetap berada di depan listener `@OnEvent` lainnya, seperti halnya tanpa prioritas. Nest mengurutkan masing-masing dari kedua grup tersebut berdasarkan prioritas secara terpisah, sehingga listener yang di-prepend tetap berjalan sebelum listener yang di-append meskipun yang terakhir memiliki prioritas lebih tinggi. Listener dengan prioritas yang sama mempertahankan urutan yang mereka miliki tanpa prioritas: urutan penemuan (discovery) untuk listener yang di-append, dan urutan penemuan terbalik untuk yang di-prepend.

Prioritas mengurutkan listener `@OnEvent` dengan nama event yang sama di antara mereka sendiri. Prioritas tidak mengubah posisi listener yang ditambahkan langsung pada `EventEmitter2`, yang tetap pada posisi saat ditambahkan. Prioritas juga tidak mengubah urutan listener wildcard (`order.*`) dan listener yang tepat (`order.created`) sebagaimana dipanggil oleh [EventEmitter2](https://github.com/EventEmitter2/EventEmitter2).

Prioritas hanya berlaku untuk listener yang memulai pekerjaannya secara sinkron saat event di-emit:

- Listener yang didaftarkan dengan `async: true`, `nextTick: true`, atau `promisify: true` ditunda, sehingga berjalan setelah setiap listener sinkron, apa pun prioritasnya. Misalnya, `@OnEvent('order.created', {{ '{' }} priority: 10, async: true {{ '}' }})` tetap berjalan setelah `notifyWarehouse()` di atas.
- Listener pada provider [request-scoped](/fundamentals/injection-scopes) atau durable me-resolve instance-nya sebelum body-nya berjalan, sehingga body-nya dapat mulai setelah listener berprioritas lebih rendah. Prioritas tidak berlaku untuk mereka.

Prioritas menentukan urutan pemanggilan listener, bukan apakah listener berikutnya berjalan. Pada semua mode, termasuk `emit()` biasa, listener berprioritas lebih tinggi yang melempar error atau reject tetap membiarkan listener setelahnya berjalan. Pemeriksaan keamanan pada prioritas yang lebih tinggi tidak dapat mengandalkan error yang dilempar untuk melewati listener berikutnya, seperti `notifyWarehouse()` di atas.

#### Mencegah kehilangan event

Event yang di-emit sebelum atau selama lifecycle hook `onApplicationBootstrap` (misalnya, dari constructor atau method `onModuleInit()`) dapat terlewat, karena listener mungkin belum terdaftar.

Untuk menghindarinya, gunakan method `waitUntilReady()` dari `EventEmitterReadinessWatcher` (diekspor dari `@nestjs/event-emitter`). Method ini mengembalikan promise yang ter-resolve setelah semua listener terdaftar. Panggil di lifecycle hook `onApplicationBootstrap` pada provider Anda sebelum meng-emit event:

```typescript
await this.eventEmitterReadinessWatcher.waitUntilReady();
this.eventEmitter.emit(
  'order.created',
  new OrderCreatedEvent({ orderId: 1, payload: {} }),
);
```

> info **Catatan** Ini hanya diperlukan untuk event yang di-emit sebelum lifecycle hook `onApplicationBootstrap` selesai.

#### Contoh

Contoh yang berfungsi tersedia di [event emitter sample](https://github.com/nestjs/nest/tree/master/sample/30-event-emitter).
