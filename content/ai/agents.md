### Agents

Agent adalah model yang memanggil tool dalam sebuah loop: agent membaca hasil yang dikembalikan setiap tool, lalu memanggil tool lain atau menjawab, sampai agent selesai menjawab atau mencapai batas panggilan modelnya.

Setiap panggilan `AiService` dengan [tools](/ai/tools), yaitu fungsi agent Anda, menjalankan loop tersebut di dalam proses Anda: tidak ada hal lain yang perlu di-deploy. Halaman ini membahas apa saja yang disertakan: loop beserta batasnya, percakapan, jawaban yang di-stream ke browser saat sedang ditulis, dan run yang tahan lama (durable) yang bertahan setelah restart dan menunggu persetujuan seseorang.

#### Loop agent

Sebuah panggilan dengan tool melakukan satu panggilan model, menjalankan tool yang diminta model, lalu melakukan panggilan model berikutnya dengan hasil tool tersebut, sampai model menjawab tanpa meminta tool. Setiap panggilan model adalah sebuah **step**, dan hasilnya mencantumkan semuanya:

```typescript
@@filename(assistant/assistant.service)
import { Injectable, Logger } from '@nestjs/common';
import { AiService } from '@nestjs/ai';

@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);

  constructor(private readonly ai: AiService) {}

  async answer(question: string, request: unknown) {
    const result = await this.ai.generateText({
      label: 'assistant',
      prompt: question,
      tools: ['find-order', 'change-address'],
      caller: { request },
      maxSteps: 5,
    });
    for (const step of result.steps) {
      const tools = step.toolCalls.map((call) => call.toolName).join(', ');
      this.logger.log(
        `Step ${step.index}: ${tools || 'answered'}, ` +
          `${step.usage.totalTokens} tokens, ${step.attempts} attempt(s)`,
      );
    }
    return result.text;
  }
}
```

Setiap step memiliki `text`, `toolCalls`, `toolResults` (apa yang dikembalikan setiap tool sebagai `output`, atau `error` yang diberitahukan kepada model), `finishReason`, `usage`, `cost`, `model` yang menjawab, dan jumlah `attempts` yang dibutuhkan.

`maxSteps` membatasi panggilan model dalam satu panggilan, secara default 10 (`defaults.maxSteps` mengubahnya untuk setiap panggilan). Ketika batas habis sementara model masih meminta tool, `generateText()` di-resolve dengan hasil yang ada, dan `finishReason`-nya adalah `'tool-calls'`; `generateObject()` ditolak dengan `AiOutputError`, karena tidak ada objek yang bisa diberikan. Tool berjalan di dalam step-nya: waktunya tidak dihitung terhadap `timeout` model, dan step yang tool-nya sudah mulai berjalan tidak pernah di-retry, sehingga tidak ada tool yang berjalan dua kali.

`toolChoice` diteruskan ke model sebagaimana milik AI SDK: `'auto'`, yang menjadi default, membiarkan model memilih, dan `'none'` menawarkan tool tetapi tidak membiarkannya memanggil satu pun. `'required'` dan `{{ '{' }} type: 'tool', toolName {{ '}' }}` membuatnya memanggil satu tool, yang tidak diterima oleh semua model.

`abortSignal` membatalkan sebuah panggilan: panggilan model yang sedang berjalan, waktu tunggu sebelum retry, dan fungsi agent yang sedang berjalan, melalui `signal` pada context-nya. Job yang tidak boleh lebih dari dua menit memberikan `abortSignal: AbortSignal.timeout(120_000)`, dan panggilan ditolak dengan alasan dari signal tersebut, tanpa retry maupun fallback.

#### Percakapan

`messages` menerima seluruh percakapan, berupa objek `ModelMessage` milik AI SDK, sebagai pengganti `prompt`. `responseMessages` dari sebuah panggilan adalah pesan yang ditambahkannya: jawaban dan panggilan tool dari model, serta hasil dari tool. Tambahkan pesan tersebut ke percakapan, lalu kirim bersama pesan pelanggan berikutnya:

```typescript
@@filename(assistant/conversations.service)
import { Injectable } from '@nestjs/common';
import { AiService } from '@nestjs/ai';
import type { ModelMessage } from 'ai';

@Injectable()
export class ConversationsService {
  // Keep conversations in your database: this one is lost on a restart.
  private readonly conversations = new Map<string, ModelMessage[]>();

  constructor(private readonly ai: AiService) {}

  async reply(conversationId: string, message: string, request: unknown) {
    const messages: ModelMessage[] = [
      ...(this.conversations.get(conversationId) ?? []),
      { role: 'user', content: message },
    ];
    const { text, responseMessages } = await this.ai.generateText({
      instructions: 'You help customers of the cat store with their orders.',
      messages,
      tools: ['find-order', 'change-address'],
      caller: { request },
    });
    this.conversations.set(conversationId, [...messages, ...responseMessages]);
    return text;
  }
}
```

`instructions` bukan bagian dari percakapan: setiap panggilan mengirimkan miliknya sendiri. Chat di browser menyimpan percakapannya sendiri, dan mengirimkannya bersama setiap pesan: lihat [Streaming ke browser](/ai/agents#streaming-ke-browser).

#### Streaming ke browser

Asisten menjawab sambil berpikir, sehingga browser menampilkan jawaban saat sedang ditulis. `streamText()` memulai panggilan dan langsung mengembalikan stream-nya, dan `pipeUIMessageStreamToResponse()` mengirimkannya, sebagai server-sent events dalam protokol UI message stream milik AI SDK, pada response yang di-inject oleh `@Res()`:

```typescript
@@filename(assistant/assistant.controller)
import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import { AiService } from '@nestjs/ai';
import { convertToModelMessages, type UIMessage } from 'ai';
import type { Request, Response } from 'express';

@Controller('assistant')
export class AssistantController {
  constructor(private readonly ai: AiService) {}

  @Post('chat')
  async chat(
    @Body() { messages }: { messages: UIMessage[] },
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const answer = this.ai.streamText({
      label: 'assistant',
      instructions:
        'You help customers of the cat store with their orders. ' +
        'Look an order up before you answer about it.',
      messages: await convertToModelMessages(messages),
      tools: ['find-order', 'change-address'],
      caller: { request },
    });
    await answer.pipeUIMessageStreamToResponse(response);
  }
}
```

Route ini bekerja sama pada Fastify maupun pada adapter Node: `pipeUIMessageStreamToResponse()` menerima response milik platform, yaitu `FastifyReply` pada Fastify, yang header-nya, jika diatur sebelum stream dimulai seperti header CORS, tetap dipertahankan. `convertToModelMessages()`, dari `ai`, mengubah objek `UIMessage` yang dikirim browser menjadi pesan model yang diterima panggilan.

Di browser, `useChat()` dari `@ai-sdk/react`, atau package AI SDK untuk Vue, Svelte, dan Angular, mengirim percakapan ke route dan membangun jawaban saat jawaban tiba:

```typescript
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';

const { messages, sendMessage, status } = useChat({
  transport: new DefaultChatTransport({ api: '/assistant/chat' }),
});
```

`parts` pada setiap pesan berisi teksnya (`type: 'text'`) dan panggilan tool yang dibuat model, sebagai part `tool-find-order` beserta `state`, `input`, dan `output`-nya. Jawaban dari setiap panggilan model dalam panggilan tersebut di-stream sebagai satu pesan, termasuk panggilan tool dan hasilnya.

- **Error.** Panggilan yang gagal sebelum chunk pertamanya akan ditolak, tanpa ada yang terkirim, sehingga exception filter pada route menanganinya. Sampai saat itu, stream di-retry, dan beralih ke model lain, seperti panggilan biasa. Kegagalan setelahnya mengakhiri stream dengan error chunk yang berisi `An error occurred.`, agar tidak ada detail server yang bocor: opsi `errorText` memberi keterangan lebih lanjut.
- **Keep-alive.** Ketika 15 detik berlalu tanpa chunk, seperti saat tool sedang bekerja, sebuah baris komentar (`: keep-alive`) dikirim, agar proxy dan load balancer tidak menutup koneksi karena dianggap idle. `useChat()` mengabaikannya. Opsi `keepAlive` mengatur intervalnya, atau `false` untuk mematikannya.
- **Browser yang menghilang.** Ketika browser menutup koneksi, panggilan model dibatalkan, begitu pula `signal` dari fungsi agent yang sedang berjalan.
- **Header.** Response-nya adalah `text/event-stream` dengan `x-accel-buffering: no`, yang memberi tahu nginx agar tidak melakukan buffering. `status` dan `headers` menambahkan milik Anda sendiri.

```typescript
await answer.pipeUIMessageStreamToResponse(response, {
  keepAlive: '10s',
  errorText: (error) =>
    error instanceof AiModelError
      ? 'The assistant is unavailable. Try again in a minute.'
      : 'Something went wrong.',
});
```

`ctx.reportProgress()` dari sebuah fungsi agent sampai ke browser sebagai chunk `data-tool-progress` yang bersifat transient, yang diteruskan `useChat()` ke callback `onData` tanpa menambahkannya ke pesan:

```typescript
@@filename(catalog/catalog.tools)
@AgentFunction({
  name: 'check-stock',
  description: 'Check the stock of a product in every warehouse',
  inputSchema: z.object({
    sku: z.string().describe('The product SKU, such as SKU-1042'),
  }),
})
async checkStock({ sku }: { sku: string }, ctx: AgentFunctionContext) {
  const warehouses = await this.stock.warehouses();
  const counts: Record<string, number> = {};
  for (const [index, warehouse] of warehouses.entries()) {
    counts[warehouse.name] = await this.stock.count(warehouse.id, sku, {
      signal: ctx.signal,
    });
    await ctx.reportProgress(index + 1, warehouses.length, warehouse.name);
  }
  return counts;
}
```

```typescript
const { messages, sendMessage } = useChat({
  transport: new DefaultChatTransport({ api: '/assistant/chat' }),
  onData: (part) => {
    if (part.type === 'data-tool-progress') {
      // { toolCallId, toolName, progress, total, message }
      console.log(part.data);
    }
  },
});
```

Stream ini memiliki pembaca lain. `pipeTextStreamToResponse(response)` mengirim teksnya saja, sebagai `text/plain`; `textStream` melakukan iterasi atasnya; `toUIMessageStream()` adalah UI message stream sebagai `ReadableStream`, dan `toUIMessageStreamResponse()` sebagai `Response` standar web. `text`, `usage`, `steps`, `finishReason`, dan `responseMessages` adalah promise yang selesai ketika panggilan berakhir, dan `result` memuat semuanya; promise tersebut ditolak dengan error dari panggilan. Panggilan hanya berjalan sekali, siapa pun yang membacanya, dan setiap pembaca mendapat seluruh stream dari awal. `abort()` membatalkannya. Kesalahan pada opsi, seperti fungsi agent yang tidak ada, langsung di-throw dari `streamText()`.

```typescript
@Post('summary')
async summary(
  @Body() { thread }: { thread: string },
  @Res() response: Response,
) {
  const answer = this.ai.streamText({
    model: 'fast',
    instructions: 'Summarize the support thread in three sentences.',
    prompt: thread,
  });
  await answer.pipeTextStreamToResponse(response);
}
```

#### Run agent yang durable

Permintaan refund membutuhkan seseorang: agent mencari order dan meminta untuk me-refund-nya, dan seseorang di tim support menyetujuinya, mungkin besok pagi, mungkin setelah deploy. `@nestjs/ai/workflows` menjalankan loop agent di atas [`@nestjs/workflows`](/reliability/workflows), dengan setiap panggilan model sebagai satu step dan setiap panggilan tool sebagai step lainnya. Run yang terhenti oleh restart akan dilanjutkan dari posisi terakhirnya, dan isi journal-nya dibaca kembali, bukan dikerjakan ulang. Install package-nya:

```bash
$ npm i --save @nestjs/workflows
```

Impor `AiWorkflowsModule` di module workflow Anda. Aplikasi mengimpor `WorkflowsModule`, dengan store di database Anda seperti dijelaskan [Durable workflows](/reliability/workflows#simpan-workflow-di-database-anda), dan `AiModule`, seperti biasa:

```typescript
@@filename(refunds/refunds.module)
import { Module } from '@nestjs/common';
import { AiWorkflowsModule } from '@nestjs/ai/workflows';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { ApprovalsController } from './approvals.controller.js';
import { RefundRequest } from './refund-request.workflow.js';
import { RefundTools } from './refund.tools.js';
import { RefundsService } from './refunds.service.js';

@Module({
  imports: [AiWorkflowsModule, OrdersModule, PaymentsModule],
  controllers: [ApprovalsController],
  providers: [RefundRequest, RefundTools, RefundsService],
})
export class RefundsModule {}
```

Jalankan agent dari workflow Anda sendiri, dengan `AiAgents`:

```typescript
@@filename(refunds/refund-request.workflow)
import { AiAgents } from '@nestjs/ai/workflows';
import { Workflow, type WorkflowContext } from '@nestjs/workflows';

export interface RefundRequestInput {
  email: string;
  customerId: string;
}

@Workflow('refund-request')
export class RefundRequest {
  constructor(private readonly agents: AiAgents) {}

  run(ctx: WorkflowContext, input: RefundRequestInput) {
    return this.agents.run(ctx, {
      label: 'refund-request',
      instructions:
        'You handle the refund requests of the cat store. Look the order ' +
        'up, and refund it when the customer is right.',
      prompt: input.email,
      tools: ['find-order', 'refund'],
      approve: ['refund'],
      caller: { user: { id: input.customerId } },
    });
  }
}
```

Mulai seperti workflow lainnya, dengan id dari tiket, sehingga memulainya lagi untuk tiket yang sama akan mengembalikan run yang sudah ada:

```typescript
@@filename(refunds/refunds.service)
import { Injectable } from '@nestjs/common';
import { WorkflowClient } from '@nestjs/workflows';
import { RefundRequest } from './refund-request.workflow.js';

@Injectable()
export class RefundsService {
  constructor(private readonly workflows: WorkflowClient) {}

  async request(ticket: { id: string; body: string; customerId: string }) {
    await this.workflows.start(
      RefundRequest,
      { email: ticket.body, customerId: ticket.customerId },
      { id: `refund-${ticket.id}` },
    );
  }
}
```

Panggilan fungsi agent yang disebut dalam `approve` menunggu seseorang sebelum dijalankan, selama yang dibutuhkan; `approvalTimeout` membatasi waktu tunggu. `pendingApprovals(runId)` mencantumkan panggilan yang menunggu, masing-masing dengan `key`, `toolName`, dan `input`-nya, dan `approve(key)` atau `reject(key, {{ '{' }} reason {{ '}' }})` menjawab salah satunya, dari mana pun tim support bekerja:

```typescript
@@filename(refunds/approvals.controller)
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { AiAgents } from '@nestjs/ai/workflows';

@Controller('refunds')
export class ApprovalsController {
  constructor(private readonly agents: AiAgents) {}

  @Get(':runId/approvals')
  pending(@Param('runId') runId: string) {
    return this.agents.pendingApprovals(runId);
  }

  @Post('approvals/:key')
  answer(
    @Param('key') key: string,
    @Body() body: { approved: boolean; reason?: string },
  ) {
    return body.approved
      ? this.agents.approve(key)
      : this.agents.reject(key, { reason: body.reason });
  }
}
```

Panggilan yang ditolak tidak dijalankan: model diberi tahu bahwa panggilan itu ditolak, beserta alasannya, lalu menjawab pelanggan. Panggilan yang tidak dijawab siapa pun dalam `approvalTimeout` juga tidak dijalankan. Jawaban pertama untuk sebuah panggilan yang berlaku, dan `approve()` dan `reject()` menerima `by`, yaitu siapa yang menjawab, yang disimpan bersama jawabannya. Selama run menunggu, instance workflow-nya ditangguhkan (suspended), dan tidak menahan proses apa pun.

Apa yang dibutuhkan run untuk dilanjutkan disimpan bersamanya, sehingga opsinya berupa data: model berdasarkan nama, fungsi agent berdasarkan nama atau berdasarkan class provider, yang disimpan run sebagai nama, dan `caller` sebagai `user` dan `scopes` yang dibutuhkan fungsi agent, karena tidak ada request yang bisa dibaca setelah restart. Fungsi agent mendapatkannya sebagai `ctx.user` dan `ctx.scopes`; dengan `@nestjs/authentication`, provider-nya bersifat [`@Public()`](/ai/tools#dengan-nestjsauthentication-dan-nestjsauthorization), seperti pada panggilan apa pun tanpa request. Panggilan model pada sebuah run menggunakan `timeout`, `retry`, dan pengaturan generation milik model dan module-nya, dan `maxSteps` serta `budget`-nya kembali ke `defaults` milik module, seperti pada sebuah panggilan.

Panggilan fungsi agent berjalan setidaknya sekali: proses yang mati saat fungsi berjalan akan menjalankannya lagi setelah restart, dengan `ctx.idempotencyKey` yang sama. Fungsi yang mengubah sesuatu meneruskan key tersebut, sehingga perubahan hanya terjadi sekali:

```typescript
@@filename(refunds/refund.tools)
import { Injectable, NotFoundException } from '@nestjs/common';
import { AgentFunction, type AgentFunctionContext } from '@nestjs/ai';
import * as z from 'zod';
import { OrdersService } from '../orders/orders.service.js';
import { PaymentsService } from '../payments/payments.service.js';

@Injectable()
export class RefundTools {
  constructor(
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
  ) {}

  @AgentFunction({
    name: 'refund',
    description: 'Refund an order to the card it was paid with',
    inputSchema: z.object({ orderId: z.string() }),
  })
  async refund({ orderId }: { orderId: string }, ctx: AgentFunctionContext) {
    const order = await this.orders.findById(orderId);
    if (!order) {
      throw new NotFoundException(`There is no order ${orderId}`);
    }
    await this.payments.refund(order.paymentId, order.total, {
      idempotencyKey: ctx.idempotencyKey,
    });
    return { refunded: order.id, amount: order.total };
  }
}
```

Kegagalan fungsi agent adalah hasil yang dibaca model, seperti pada panggilan mana pun, bukan kegagalan step-nya. Panggilan model mempertahankan retry, timeout, dan model fallback-nya; panggilan yang tetap gagal akan di-retry sebagai step dari workflow, yang menunggu secara durable di antara percobaan (tiga percobaan secara default). Setelah `stepsPerInstance` panggilan model (10), run dilanjutkan dalam child workflow, sehingga journal tidak ada instance yang menjadi panjang: setiap resume memutarnya ulang secara penuh, dan ukurannya dibatasi. `maxSteps` (25) membatasi panggilan model dalam sebuah run.

Run di-resolve dengan hasil yang di-resolve oleh `generateText()`, yaitu `text`, `steps`, `toolResults`, dan sisanya, sebagai JSON: itu adalah output dari workflow, yang juga dibaca oleh `getStatus(runId)` milik `WorkflowClient`.

Opsi dari `run()`:

| Opsi | Default | Deskripsi |
| --- | --- | --- |
| `model`, `fallback` | `'default'`, milik model | Model, berdasarkan nama |
| `instructions`, `prompt`, `messages` | | Seperti pada sebuah panggilan |
| `tools` | | Nama fungsi agent dan class provider, disimpan sebagai nama |
| `approve` | `[]` | Fungsi agent, di antara `tools`, yang panggilannya menunggu persetujuan seseorang |
| `approvalTimeout` | sampai dijawab | Berapa lama sebuah panggilan menunggu persetujuannya |
| `caller` | | `user` dan `scopes` tempat fungsi agent dijalankan |
| `maxSteps` | `defaults.maxSteps`, jika tidak `25` | Panggilan model dalam run |
| `stepsPerInstance` | `10` | Panggilan model dalam satu instance workflow, sebelum run dilanjutkan dalam child |
| `budget` | `defaults.budget` | `maxTokens` dan `maxCost`, selama run |
| `label`, `toolChoice`, `maxOutputTokens`, `temperature`, `providerOptions` | | Seperti pada sebuah panggilan |
