### Tools

Sebuah agent function adalah method dari salah satu provider Anda yang dapat dipanggil oleh model, dengan argumen yang diisi sendiri oleh model, untuk mencari sesuatu atau mengubah sesuatu: model membaca apa yang dikembalikan method tersebut, lalu memanggil function lain atau menjawab. Anda menulis sebuah agent function; model menerimanya sebagai sebuah tool.

Asisten toko menjawab pertanyaan tentang pesanan, sehingga modelnya harus mencari pesanan. Di `@nestjs/ai`, method yang melakukannya didekorasi dengan `@AgentFunction()`, dan dijalankan melalui guard, interceptor, pipe, dan exception filter milik class dan method-nya, sebagai pengguna yang diwakili oleh model. Tidak diperlukan apa pun selain `@nestjs/ai`.

#### Mendefinisikan sebuah agent function

`inputSchema` mendeskripsikan argumen function: JSON Schema-nya dikirim ke model, dan setiap pemanggilan divalidasi terhadapnya sebelum method dijalankan. Model memilih function berdasarkan name dan description-nya, lalu mengisi argumen dari teks `.describe()` masing-masing:

```typescript
@@filename(orders/orders.tools)
import { Injectable, NotFoundException } from '@nestjs/common';
import { AgentFunction } from '@nestjs/ai';
import * as z from 'zod';
import { OrdersService } from './orders.service.js';

@Injectable()
export class OrdersTools {
  constructor(private readonly orders: OrdersService) {}

  @AgentFunction({
    name: 'find-order',
    description: 'Find an order by its id, with its status',
    inputSchema: z.object({
      orderId: z.string().describe('The order id, such as ord_123'),
    }),
  })
  async find({ orderId }: { orderId: string }) {
    const order = await this.orders.findById(orderId);
    if (!order) {
      throw new NotFoundException(`There is no order ${orderId}`);
    }
    return { id: order.id, status: order.status, total: order.total };
  }
}
```

`@AgentFunction()` menerima empat opsi, semuanya opsional:

- **`name`**: nama yang dipakai untuk mendaftar function pada pemanggilan, dan nama yang dipakai model untuk memanggilnya. Defaultnya adalah nama method, dan harus terdiri dari 1 sampai 64 karakter dari `A-Z a-z 0-9 _ -`, yaitu yang diterima provider model sebagai nama tool.
- **`description`**: apa yang dilakukan function, untuk model.
- **`inputSchema`**: argumennya, sebagai object schema. Tanpa schema, function tidak menerima argumen.
- **`scopes`**: scope yang harus dimiliki pemanggil: lihat [Siapa yang diwakili agent](/ai/tools#siapa-yang-diwakili-agent).

Daftarkan class sebagai provider, seperti biasa:

```typescript
@@filename(orders/orders.module)
@Module({
  providers: [OrdersService, OrdersTools],
  exports: [OrdersService],
})
export class OrdersModule {}
```

`AiModule` menemukan agent function dari setiap module dalam aplikasi; opsi `include` miliknya membatasi pencarian hanya pada module yang tercantum.

#### Memberikan tool pada sebuah pemanggilan

Sebuah pemanggilan mencantumkan, dalam `tools`, agent function yang boleh digunakan modelnya, berdasarkan name atau class provider (setiap agent function dari class tersebut), dan menyatakan siapa yang diwakilinya dengan `caller`:

```typescript
@@filename(assistant/assistant.controller)
import { Body, Controller, Post, Req } from '@nestjs/common';
import { AiService } from '@nestjs/ai';
import type { Request } from 'express';

@Controller('assistant')
export class AssistantController {
  constructor(private readonly ai: AiService) {}

  @Post('questions')
  async ask(@Body() body: { question: string }, @Req() request: Request) {
    const { text } = await this.ai.generateText({
      instructions:
        'You help customers of the cat store with their orders. ' +
        'Look an order up before you answer about it.',
      prompt: body.question,
      tools: ['find-order'],
      caller: { request },
    });
    return { answer: text };
  }
}
```

Model hanya menerima function yang dicantumkan pemanggilan, sebagai tool, dan tidak ada yang lain. Ketika model memanggil salah satunya, argumen divalidasi terhadap schema function, method dijalankan, dan hasil yang dikembalikannya dikirim kembali ke model, yang kemudian memanggil function lain atau menjawab. Setiap jawaban model adalah satu pemanggilan model, dan `maxSteps`, defaultnya 10, membatasi berapa banyak yang dilakukan sebuah pemanggilan: lihat [Agent loop](/ai/agents#loop-agent). Argumen yang ditolak schema tidak akan pernah mencapai method, maupun guard-nya: model diberi tahu apa yang salah, dan dapat mencoba lagi.

Kesalahan akan gagal lebih awal:

- Pemanggilan yang mencantumkan agent function yang tidak ada, atau class tanpa agent function, ditolak sebelum apa pun dikirim: `There is no agent function named "find-orders". Agent functions: find-order, change-address.`
- Name yang ditolak provider model gagal saat startup, dengan menyebutkan method-nya. Begitu pula dua agent function dengan name yang sama, dan agent function pada provider request-scoped: berikan apa yang dibutuhkan pemanggilan melalui `caller`.
- Demikian pula schema yang bukan Standard Schema dengan JSON Schema, atau yang tidak mendeskripsikan sebuah object.

Model membaca apa yang dikembalikan method sebagai JSON: `Date` sebagai string ISO-nya, dan `undefined` sebagai `null`. Method yang juga melayani klien MCP boleh mengembalikan `CallToolResult` MCP: model membaca `structuredContent`-nya, atau jika tidak ada, blok teksnya, digabungkan. Gambar, audio, dan blok lainnya tidak sampai ke model, dan sebuah warning di log menyatakannya. Hasil dengan `isError: true` adalah tool error, beserta teksnya.

#### Context pemanggilan

Sebuah agent function dipanggil dengan argumennya dan sebuah `AgentFunctionContext`, dari `@nestjs/ai`:

| Property | Apa itu |
| --- | --- |
| `name` | Name dari agent function |
| `request` | Request HTTP tempat pemanggilan berjalan, `caller.request`, beserta header-nya dan `user` yang ditetapkan autentikasi Anda padanya |
| `user`, `scopes` | `caller.user` dan `caller.scopes`: siapa yang diwakili pemanggilan jika tidak ada request, seperti pada queue job |
| `toolCallId` | Id dari model untuk tool call ini, untuk mengaitkan log function dengan percakapan |
| `idempotencyKey` | Dalam [durable run](/ai/agents#run-agent-yang-durable), sama untuk setiap percobaan pemanggilan ini; `undefined` di tempat lain |
| `messages` | Percakapan yang sudah dibaca model saat memanggil function, tanpa system prompt |
| `signal` | Sebuah `AbortSignal`, yang dibatalkan ketika pemanggilan dibatalkan: teruskan ke `fetch()` dan database Anda |
| `reportProgress(progress, total?, message?)` | Dalam [streamed answer](/ai/agents#streaming-ke-browser), mengirim progres pemanggilan ke browser; di tempat lain, tidak melakukan apa pun |

`change-address` memungkinkan asisten mengubah alamat pengiriman sebuah pesanan. Function ini meneruskan `signal` pemanggilan ke database, dan sebuah guard memeriksa bahwa pesanan tersebut milik pelanggan:

```typescript
@@filename(assistant/assistant.tools)
import { Injectable, UseGuards } from '@nestjs/common';
import { AgentFunction, type AgentFunctionContext } from '@nestjs/ai';
import * as z from 'zod';
import { OrdersService } from '../orders/orders.service.js';
import { OrderOwnerGuard } from './order-owner.guard.js';

@Injectable()
export class AssistantTools {
  constructor(private readonly orders: OrdersService) {}

  @AgentFunction({
    name: 'change-address',
    description:
      'Change the delivery address of an order that has not shipped yet',
    inputSchema: z.object({
      orderId: z.string().describe('The order id, such as ord_123'),
      address: z.string().min(10).describe('The full new address'),
    }),
  })
  @UseGuards(OrderOwnerGuard)
  async changeAddress(
    { orderId, address }: { orderId: string; address: string },
    ctx: AgentFunctionContext,
  ) {
    const order = await this.orders.changeAddress(orderId, address, {
      signal: ctx.signal,
    });
    return { id: order.id, address: order.address };
  }
}
```

#### Siapa yang diwakili agent

`caller` menyatakan siapa yang diwakili sebuah pemanggilan, dan agent function, guard-nya, serta package autentikasi membacanya dari context:

- **`request`**: dalam sebuah route, request HTTP dari Express, Fastify, atau adapter Node, seperti yang diinjeksikan `@Req()`. Function melihatnya sebagai `ctx.request`, beserta `user` yang ditetapkan autentikasi Anda padanya, seperti yang dilihat guard sebuah route.
- **`user`** dan **`scopes`**: jika tidak ada request, seperti pada queue job atau scheduled task, siapa yang diwakili pemanggilan dan apa yang boleh mereka lakukan. Keduanya adalah `ctx.user` dan `ctx.scopes`.

Agent function yang `@AgentFunction()`-nya mendeklarasikan `scopes` hanya berjalan untuk pemanggil yang memilikinya di `caller.scopes`: jika tidak, pemanggilan ditolak sebelum guard apa pun berjalan, dan model membaca `Forbidden: this tool needs the scope(s) orders:refund`. Sebuah job malam meninjau permintaan refund yang belum dijawab siapa pun, sebagai bot refund toko:

```typescript
@@filename(refunds/refund-review.service)
import { Injectable } from '@nestjs/common';
import { AiService } from '@nestjs/ai';

@Injectable()
export class RefundReviewService {
  constructor(private readonly ai: AiService) {}

  review(ticket: { body: string }) {
    return this.ai.generateText({
      label: 'refund-review',
      instructions:
        'Decide whether the refund request is justified, and refund the ' +
        'order if it is.',
      prompt: ticket.body,
      tools: ['find-order', 'refund'],
      caller: {
        user: { id: 'refund-bot', team: 'support' },
        scopes: ['orders:refund'],
      },
    });
  }
}
```

Tidak ada yang dibuat-buat untuk apa yang tidak dimiliki pemanggil: pemanggilan tanpa `caller` menjalankan agent function-nya tanpa request, tanpa user, dan tanpa scope.

#### Guard, interceptor, pipe, dan filter

Setiap pemanggilan agent function berjalan melalui enhancer Nest, yang di-bind pada class, pada method, atau secara global, seperti pada sebuah route. Tipe execution context-nya adalah `'ai'`, dan `AiExecutionContext` membaca pemanggilan tersebut. Seorang pelanggan hanya boleh mengubah pesanannya sendiri:

```typescript
@@filename(assistant/order-owner.guard)
import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { AiExecutionContext, type AiContextType } from '@nestjs/ai';
import { OrdersService } from '../orders/orders.service.js';

@Injectable()
export class OrderOwnerGuard implements CanActivate {
  constructor(private readonly orders: OrdersService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType<AiContextType>() !== 'ai') {
      return false;
    }
    const call = AiExecutionContext.create(context);
    const { orderId } = call.getInput<{ orderId: string }>();
    const order = await this.orders.findById(orderId);
    return order?.customerId === call.getRequest()?.user?.id;
  }
}
```

`AiExecutionContext.create(context)` memiliki `getType()`, `getInput()` (argumen, juga `switchToRpc().getData()`), `getContext()` (`AgentFunctionContext`), `getName()`, dan `getRequest()`. Sebuah pemanggilan agent function melewati tahap berikut, secara berurutan:

1. Argumen divalidasi terhadap schema function.
2. `scopes` function diperiksa terhadap scope pemanggil.
3. Guard berjalan, yang global lebih dulu, lalu interceptor dan pipe, seperti di sekitar sebuah route handler.
4. Method berjalan, dengan argumen dan context.

Pipe melihat argumen sebagai `body` pemanggilan, sehingga `ValidationPipe` memvalidasi class DTO yang Anda gunakan untuk mengetikkannya, setelah schema function melakukannya, dan pipe melihat context sebagai parameter `custom`, yang dilewati oleh `ValidationPipe`. Custom parameter decorator yang dibuat dengan `createParamDecorator()` bekerja setelah argumen dan context: `changeAddress(input, ctx, @CurrentUser() user)`.

Interceptor melihat nilai kembalian method sebelum model melihatnya. Yang ini mencatat log setiap pemanggilan, dengan id tool call dari model:

```typescript
@@filename(common/tool-audit.interceptor)
import {
  Injectable,
  Logger,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { AiExecutionContext } from '@nestjs/ai';
import { tap, type Observable } from 'rxjs';

@Injectable()
export class ToolAuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger('AgentFunctions');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const call = AiExecutionContext.create(context);
    const { toolCallId } = call.getContext();
    return next
      .handle()
      .pipe(tap(() => this.logger.log(`${call.getName()} (${toolCallId})`)));
  }
}
```

Apa yang di-throw sebuah agent function sampai ke model sebagai error yang dapat dipulihkan, dan diberitahukan kepada pengguna: penolakan guard sebagai `Forbidden resource`, pesan dari `HttpException` (misalnya `BadRequestException('The address has no postcode')`), dan `Internal server error` untuk error lainnya, yang dicatat oleh exception handler Nest dan pesannya tidak pernah sampai ke model. Sebuah exception filter dapat menjawab sebagai gantinya: apa yang dikembalikannya menjadi hasil function.

> warning **Peringatan** Guard, interceptor, dan filter global (`APP_GUARD`, `app.useGlobalGuards()`) juga berjalan pada pemanggilan agent function, seperti pada pemanggilan MCP. Enhancer yang ditulis untuk route HTTP yang membaca `context.switchToHttp()` sebaiknya memeriksa `context.getType() === 'http'` terlebih dahulu.

#### Melayani klien MCP juga

API pesanan sudah memiliki [MCP server](/mcp/overview), yang kliennya, yaitu asisten tim dukungan, juga memanggil `find-order`. Satu method melayani kedua konsumen: method tersebut membawa `@Tool()` dari [`@nestjs/mcp`](/mcp/primitives#tools), untuk klien MCP, dan `@AgentFunction()`, untuk agent aplikasi, masing-masing dengan opsinya sendiri. Tidak satu pun decorator membaca yang lain: method dengan `@Tool()` saja bukan agent function, dan yang dengan `@AgentFunction()` saja bukan MCP tool. Sebuah konstanta schema menghemat penulisan schema dua kali:

```typescript
@@filename(orders/orders.tools)
import { Injectable, NotFoundException, UseGuards } from '@nestjs/common';
import { AgentFunction } from '@nestjs/ai';
import { Tool } from '@nestjs/mcp';
import * as z from 'zod';
import { OrderVisibilityGuard } from './order-visibility.guard.js';
import { OrdersService } from './orders.service.js';

const FindOrderInput = z.object({
  orderId: z.string().describe('The order id, such as ord_123'),
});

@Injectable()
export class OrdersTools {
  constructor(private readonly orders: OrdersService) {}

  @Tool({
    name: 'find-order',
    description: 'Find an order by its id, with its status',
    inputSchema: FindOrderInput,
    annotations: { readOnlyHint: true },
  })
  @AgentFunction({
    name: 'find-order',
    description: 'Find an order by its id, with its status',
    inputSchema: FindOrderInput,
  })
  @UseGuards(OrderVisibilityGuard)
  async find({ orderId }: { orderId: string }) {
    const order = await this.orders.findById(orderId);
    if (!order) {
      throw new NotFoundException(`There is no order ${orderId}`);
    }
    return { id: order.id, status: order.status, total: order.total };
  }
}
```

Setiap konsumen menemukan decorator-nya sendiri: `McpModule` melayani method `@Tool()` dari module yang dicantumkan `include`-nya, dan `AiModule` menemukan method `@AgentFunction()`:

```typescript
@@filename(app.module)
@Module({
  imports: [
    AiModule.forRoot({
      isGlobal: true,
      models: { default: anthropic('claude-opus-5-5') },
    }),
    McpModule.forRoot({
      name: 'cat-store',
      version: '1.0.0',
      include: [OrdersModule],
    }),
    OrdersModule,
    AssistantModule,
  ],
})
export class AppModule {}
```

Klien MCP mendapatkan `find-order`, dan asisten dapat memanggil `find-order` dan `change-address`, yang tidak memiliki `@Tool()`.

Kedua jenis pemanggilan memiliki tipe context sendiri: `'mcp'` untuk pemanggilan klien MCP, yang dibaca `McpExecutionContext`, dan `'ai'` untuk pemanggilan agent, yang dibaca `AiExecutionContext`. Guard, interceptor, dan filter dari method yang melayani keduanya melihat keduanya, dan membedakannya dengan `context.getType()`. `find-order` hanya menampilkan pesanan milik pelanggan itu sendiri melalui asisten, dan semua pesanan kepada klien MCP tim dukungan:

```typescript
@@filename(orders/order-visibility.guard)
import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { AiExecutionContext, type AiContextType } from '@nestjs/ai';
import type { McpContextType } from '@nestjs/mcp';
import { OrdersService } from './orders.service.js';

@Injectable()
export class OrderVisibilityGuard implements CanActivate {
  constructor(private readonly orders: OrdersService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    switch (context.getType<AiContextType | McpContextType>()) {
      case 'mcp':
        return true;
      case 'ai': {
        const call = AiExecutionContext.create(context);
        const { orderId } = call.getInput<{ orderId: string }>();
        const order = await this.orders.findById(orderId);
        return !order || order.customerId === call.getRequest()?.user?.id;
      }
      default:
        return false;
    }
  }
}
```

Argumen kedua method adalah `McpContext` untuk pemanggilan klien MCP, dan `AgentFunctionContext` untuk pemanggilan agent. Custom parameter decorator, yang dibuat dengan `createParamDecorator()`, juga berjalan untuk kedua jenis pemanggilan, dan `ExecutionContext` yang diterimanya memiliki tipe pemanggilan tempat decorator tersebut berjalan.

#### Dengan `@nestjs/authentication` dan `@nestjs/authorization`

[`@nestjs/authentication`](/security/authentication) dan [`@nestjs/authorization`](/security/authorization) membaca pemanggilan agent function seperti membaca pemanggilan klien MCP: dari argumennya, dengan request tempat pemanggilan berjalan. Dalam sebuah route, global authentication guard mengautentikasi setiap pemanggilan dari request tempat ia berjalan (sekali saja: hasil route digunakan ulang), `@CurrentUser()` dan `AuthenticationContext` bekerja di agent function, dan policy `@Can()` memutuskan setiap pemanggilan. Agent function yang tidak mendeklarasikan `@Can()` ditolak, seperti sebuah route, dan model membaca `Forbidden`:

```typescript
@@filename(orders/orders.tools)
@AgentFunction({
  name: 'cancel-order',
  description: 'Cancel an order that has not shipped yet',
  inputSchema: z.object({ orderId: z.string() }),
})
@Can(OrderPolicy, 'cancel')
cancel(
  { orderId }: { orderId: string },
  ctx: AgentFunctionContext,
  @CurrentUser() customer: Customer,
) {
  return this.orders.cancel(orderId, customer.id);
}
```

Dalam sebuah job, tidak ada request. `@Can()` menemukan `user` pemanggil pada context, dan authentication guard memperlakukan pemanggilan sebagai anonim, seperti pada stdio, sehingga tandai provider dari agent function yang dipanggil job dengan `@Public()`:

```typescript
@@filename(refunds/refund.tools)
@Injectable()
@Public()
export class RefundTools {
  constructor(private readonly orders: OrdersService) {}

  @AgentFunction({
    name: 'refund',
    description: 'Refund an order to the card it was paid with',
    inputSchema: z.object({ orderId: z.string() }),
    scopes: ['orders:refund'],
  })
  @Can(OrderPolicy, 'refund')
  refund({ orderId }: { orderId: string }) {
    return this.orders.refund(orderId);
  }
}
```

Penolakan berupa `UnauthorizedException` atau `ForbiddenException` milik Nest, seperti pada sebuah route, dan model membacanya sebagai error tool: `Unauthorized`, atau `Forbidden`.

> info **Petunjuk** Ini membutuhkan `@nestjs/authentication` 0.1.4 dan `@nestjs/authorization` 0.1.2 atau yang lebih baru, versi pertama yang mengenal tipe context `'ai'`.

#### Tool dalam pemanggilan AI SDK Anda sendiri

`AiTools` mengubah agent function menjadi tool milik AI SDK: `select()` menerima daftar yang sama dengan `tools` pada sebuah pemanggilan, dan `caller` tempat pemanggilannya berjalan, untuk kode yang memanggil AI SDK sendiri. Function tetap mempertahankan schema, scope, dan enhancer-nya:

```typescript
@@filename(support/summaries.service)
@Injectable()
export class SummariesService {
  constructor(
    @InjectModel('fast') private readonly model: LanguageModel,
    private readonly tools: AiTools,
  ) {}

  summarize(thread: string, request: Request) {
    return generateText({
      model: this.model,
      prompt: thread,
      tools: this.tools.select(['find-order'], { caller: { request } }),
      stopWhen: stepCountIs(3),
    });
  }
}
```

`stopWhen` dan `stepCountIs()` adalah milik AI SDK: ia menjalankan loop-nya sendiri di sini, seperti pada setiap pemanggilannya.
