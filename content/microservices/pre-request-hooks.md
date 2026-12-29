### Pre-request hook

Pre-request hook adalah fungsi yang dijalankan sebelum semua enhancer (guard, interceptor, dan pipe) pada setiap pemanggilan pattern handler. Fitur ini adalah padanan middleware HTTP di microservices: tempat untuk menetapkan konteks per-request yang harus terlihat oleh guard dan seluruh sisa pipeline.

> info **Petunjuk** Interface `PreRequestHook` diekspor dari package `@nestjs/common`.

Hook dijalankan di awal urutan berikut:

```
Incoming message
  └─ Pre-request hooks  (registration order)
       └─ Guards
            └─ Interceptors
                 └─ Pipes
                      └─ Handler
```

Exception yang dilempar di dalam hook akan ditangkap oleh wrapper yang sama yang mencakup sisa pipeline, sehingga [exception filter](/microservices/exception-filters) Anda yang sudah ada akan menanganinya tanpa konfigurasi tambahan.

#### Mengikat hook

Daftarkan hook pada instance microservice menggunakan method `registerPreRequestHook()`, sebelum microservice diinisialisasi (yaitu, sebelum memanggil `app.listen()` atau `app.init()`). Hook yang didaftarkan setelah inisialisasi akan diabaikan, dan Nest akan mencatat peringatan. Beberapa pemanggilan akan mengakumulasi hook sesuai urutan pendaftaran.

Setiap hook menerima sebuah `ExecutionContext` dan sebuah fungsi `next`. Memanggil `next()` akan melanjutkan ke hook berikutnya atau, jika tidak ada lagi hook yang tersisa, ke pipeline guard → interceptor → pipe → handler. Hook harus mengembalikan sebuah `Observable`: baik yang dihasilkan oleh `next()`, maupun yang membungkusnya.

> warning **Peringatan** Jika sebuah hook tidak memanggil `next()`, handler tidak akan pernah dijalankan. Ini adalah kontrak yang sama seperti middleware HTTP.

> info **Catatan** Dalam [aplikasi hibrida](/faq/hybrid-application), `connectMicroservice()` langsung menginisialisasi microservice yang terhubung (kecuali Anda meneruskan `deferInitialization: true` pada argumen keduanya), sehingga hook yang didaftarkan pada instance yang dikembalikan setelahnya tidak akan diterapkan.

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { Transport, MicroserviceOptions } from '@nestjs/microservices';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    AppModule,
    { transport: Transport.TCP },
  );

  app.registerPreRequestHook((ctx, next) => {
    return next();
  });

  await app.listen();
}
await bootstrap();
@@switch
import { NestFactory } from '@nestjs/core';
import { Transport } from '@nestjs/microservices';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.createMicroservice(AppModule, {
    transport: Transport.TCP,
  });

  app.registerPreRequestHook((ctx, next) => {
    return next();
  });

  await app.listen();
}
await bootstrap();
```

#### Propagasi AsyncLocalStorage

Kasus penggunaan yang umum adalah menginisialisasi `AsyncLocalStorage` sebelum guard dijalankan, sehingga store tersedia di seluruh pipeline:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { Transport, MicroserviceOptions } from '@nestjs/microservices';
import { Observable } from 'rxjs';
import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';
import { AppModule } from './app.module.js';

export const als = new AsyncLocalStorage<{ correlationId: string }>();

async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    AppModule,
    { transport: Transport.TCP },
  );

  app.registerPreRequestHook((ctx, next) => {
    return new Observable(subscriber => {
      als.run({ correlationId: randomUUID() }, () => {
        next().subscribe(subscriber);
      });
    });
  });

  await app.listen();
}
await bootstrap();
@@switch
import { NestFactory } from '@nestjs/core';
import { Transport } from '@nestjs/microservices';
import { Observable } from 'rxjs';
import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';
import { AppModule } from './app.module.js';

export const als = new AsyncLocalStorage();

async function bootstrap() {
  const app = await NestFactory.createMicroservice(AppModule, {
    transport: Transport.TCP,
  });

  app.registerPreRequestHook((ctx, next) => {
    return new Observable(subscriber => {
      als.run({ correlationId: randomUUID() }, () => {
        next().subscribe(subscriber);
      });
    });
  });

  await app.listen();
}
await bootstrap();
```

Karena hook dijalankan sebelum guard, `als.getStore()` mengembalikan store yang sudah diinisialisasi di dalam guard, interceptor, atau handler mana pun:

```typescript
@@filename(correlation.guard)
import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { als } from './main.js';

@Injectable()
export class CorrelationGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { correlationId } = als.getStore()!;
    return true;
  }
}
@@switch
import { Injectable } from '@nestjs/common';
import { als } from './main.js';

@Injectable()
export class CorrelationGuard {
  canActivate(context) {
    const { correlationId } = als.getStore();
    return true;
  }
}
```

#### Logging dan metrik

Anda dapat menerapkan operator RxJS ke `Observable` yang dikembalikan oleh `next()` untuk mengamati seluruh lifecycle handler:

```typescript
@@filename(main)
import { tap, catchError } from 'rxjs/operators';
import { throwError } from 'rxjs';

app.registerPreRequestHook((ctx, next) => {
  const handler = ctx.getHandler().name;
  const start = Date.now();

  return next().pipe(
    tap(() => console.log(`[${handler}] completed in ${Date.now() - start}ms`)),
    catchError(err => {
      console.error(`[${handler}] failed:`, err.message);
      return throwError(() => err);
    }),
  );
});
@@switch
import { tap, catchError } from 'rxjs/operators';
import { throwError } from 'rxjs';

app.registerPreRequestHook((ctx, next) => {
  const handler = ctx.getHandler().name;
  const start = Date.now();

  return next().pipe(
    tap(() => console.log(`[${handler}] completed in ${Date.now() - start}ms`)),
    catchError(err => {
      console.error(`[${handler}] failed:`, err.message);
      return throwError(() => err);
    }),
  );
});
```

> info **Petunjuk** Pre-request hook bersifat global: Anda tidak dapat mendaftarkannya untuk pattern individual. Ketika tidak ada hook yang terdaftar, Nest melewatkan seluruh rantai hook, sehingga fitur ini tidak menambah overhead. Pre-request hook tidak berlaku untuk gateway WebSocket.
