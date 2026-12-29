### Testing

Test untuk kode yang memanggil model tidak memanggil model provider: `FakeModel`, dari `@nestjs/ai/testing`, adalah language model yang menjawab setiap panggilan dengan jawaban berikutnya dari daftar jawaban yang Anda berikan, dan merekam setiap panggilan yang diterimanya.

Fake model adalah `LanguageModel` yang sebenarnya, sehingga semua yang ada di sekitarnya berjalan seperti di production: pengaturan module, retry, timeout dan fallback model, schema, agent function beserta enhancer-nya, dan streaming. Hanya jaringan yang dihilangkan.

#### The fake model

`FakeModel` menerima jawabannya secara berurutan:

```typescript
import { FakeModel, providerError } from '@nestjs/ai/testing';

const model = new FakeModel([
  // 1. Text
  'Your order has shipped.',
  // 2. A tool call, and the answer after it, a function of the call
  { toolCalls: [{ name: 'find-order', input: { orderId: 'ord_123' } }] },
  (call) => `The order is ${JSON.stringify(call.toolResults[0].output)}`,
  // 3. An object, for generateObject()
  { object: { category: 'shipping', orderId: 'ord_123', urgent: false } },
  // 4. A provider's error: overloaded
  providerError(529),
]);
```

| Jawaban | Yang dilakukan model |
| --- | --- |
| Sebuah string | Menjawab dengan teks tersebut |
| `{{ '{' }} text {{ '}' }}` | Sama, dengan opsi di bawah |
| `{{ '{' }} toolCalls {{ '}' }}` | Memanggil tool, masing-masing dengan `name`, `input` (default `{{ '{' }}{{ '}' }}`) dan `id` (default `call-1`, `call-2`, ...) |
| `{{ '{' }} object {{ '}' }}` | Menjawab dengan object sebagai JSON, yang dibaca oleh `generateObject()` |
| Sebuah `Error` | Gagal dengan error tersebut, seperti request sebuah provider |
| Sebuah fungsi dari panggilan | Menjawab dengan nilai yang dikembalikannya, salah satu dari yang di atas, atau promise darinya |

Object jawaban juga menerima:

| Opsi | Fungsinya |
| --- | --- |
| `usage` | Token yang dilaporkan jawaban: `inputTokens` dan `outputTokens` (masing-masing 10 secara default), `cachedInputTokens`, `reasoningTokens` |
| `finishReason` | Default `'tool-calls'` jika ada tool call, selain itu `'stop'` |
| `delay` | Milidetik sebelum menjawab, atau sebelum stream terbuka. Abort pada panggilan, dan timeout-nya, memotongnya |
| `chunkDelay` | Milidetik di antara chunk sebuah stream, yang mengirim teksnya dalam chunk seukuran kata |
| `streamError` | Error yang membuat stream gagal setelah teksnya, seperti koneksi yang terputus |

Jika diberi fungsi sebagai pengganti daftar, `new FakeModel((call) => ...)` menjawab setiap panggilan dengan fungsi tersebut. `reply(...answers)` menambahkan jawaban setelah jawaban yang belum terpakai, dan `fakeModel(...answers)` sama dengan `new FakeModel(answers)`. Panggilan yang tidak memiliki sisa jawaban akan gagal: `FakeModel: no answer left for call 4. Give it more answers.`

`providerError(status, {{ '{' }} message, retryAfter {{ '}' }})` adalah error yang dilempar provider `@ai-sdk/*` untuk error HTTP: sebuah `APICallError`, yang dapat di-retry untuk 408, 409, 429 dan 5xx, dengan header `retry-after` jika `retryAfter` (dalam detik) diatur.

`calls` mendaftar apa yang diterima model, dan `lastCall` adalah yang terakhir:

| Property | Isinya |
| --- | --- |
| `instructions` | System prompt |
| `lastUserMessage` | Teks pesan user terakhir |
| `toolResults` | Apa yang dikembalikan tool pada langkah sebelumnya, sebagaimana dibaca model: `toolName`, `toolCallId` dan `output`, yaitu pesan error untuk tool yang gagal |
| `tools` | Nama tool yang ditawarkan kepada model |
| `stream` | Apakah panggilan di-stream |
| `options` | Semua yang dikirim ke model, sebagai call options tingkat provider milik AI SDK: `prompt`, `tools`, `responseFormat`, `maxOutputTokens`, `headers` dan lainnya |

#### Testing a service

Daftarkan `AiModule` di testing module, dengan fake model di bawah nama yang digunakan service:

```typescript
@@filename(support/triage.service.spec)
import { Test } from '@nestjs/testing';
import { AiModule } from '@nestjs/ai';
import { FakeModel } from '@nestjs/ai/testing';
import { TriageService } from './triage.service.js';

describe('TriageService', () => {
  it('sorts an email', async () => {
    const fast = new FakeModel([
      { object: { category: 'shipping', orderId: 'ord_123', urgent: true } },
    ]);
    const moduleRef = await Test.createTestingModule({
      imports: [
        AiModule.forRoot({ models: { default: new FakeModel(), fast } }),
      ],
      providers: [TriageService],
    }).compile();

    const triage = await moduleRef
      .get(TriageService)
      .triage('Where is ord_123? It was due on Monday.');

    expect(triage).toEqual({
      category: 'shipping',
      orderId: 'ord_123',
      urgent: true,
    });
    expect(fast.lastCall?.instructions).toContain('support email');
    expect(fast.lastCall?.lastUserMessage).toBe(
      'Where is ord_123? It was due on Monday.',
    );
    expect(fast.lastCall?.options.responseFormat).toMatchObject({
      type: 'json',
    });
  });
});
```

Jawaban yang tidak cocok dengan schema menguji penanganan `AiOutputError` oleh service: berikan ke model `'Sure! Here it is.'`, atau object dengan satu field yang hilang.

#### Retries, timeouts and fallback

`providerError()` dan `delay` menguji apa yang terjadi saat provider gagal, atau terlalu lama. Atur retry module tanpa backoff, dan setiap attempt dengan timeout singkat, agar test tidak menunggu:

```typescript
@@filename(support/replies.service.spec)
import { Test } from '@nestjs/testing';
import { AiModelError, AiModule } from '@nestjs/ai';
import { FakeModel, providerError } from '@nestjs/ai/testing';
import { ResilienceTimeoutError } from '@nestjs/resilience';
import { RepliesService } from './replies.service.js';

async function createReplies(fast: FakeModel, main: FakeModel) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      AiModule.forRoot({
        models: { default: main, fast: { model: fast, fallback: 'default' } },
        defaults: {
          timeout: 50,
          retry: { attempts: 2, backoff: { delay: 0 } },
        },
      }),
    ],
    providers: [RepliesService],
  }).compile();
  return moduleRef.get(RepliesService);
}

describe('RepliesService', () => {
  it('falls back to the default model when the fast one fails', async () => {
    const fast = new FakeModel([providerError(529), providerError(529)]);
    const main = new FakeModel(['Thanks for writing in!']);
    const replies = await createReplies(fast, main);

    await expect(replies.draft('Hello')).resolves.toBe(
      'Thanks for writing in!',
    );
    expect(fast.calls).toHaveLength(2);
  });

  it('gives up when every model fails', async () => {
    const fast = new FakeModel(() => providerError(500));
    const main = new FakeModel(() => ({ text: 'Too late', delay: 1_000 }));
    const replies = await createReplies(fast, main);

    const error = await replies.draft('Hello').catch((error: unknown) => error);

    expect(error).toBeInstanceOf(AiModelError);
    expect((error as AiModelError).attempts).toHaveLength(4);
    expect((error as AiModelError).cause).toBeInstanceOf(
      ResilienceTimeoutError,
    );
  });
});
```

Model cepat gagal dua kali, dan model default memerlukan waktu lebih lama dari 50 milidetik yang dimiliki setiap attempt, sebanyak dua kali: total empat attempt, dan error yang terakhir menjadi `cause`.

#### Overriding models in end-to-end tests

`overrideModels()` menempatkan fake model sebagai pengganti model milik aplikasi, berdasarkan nama, dan mempertahankan sisa definisinya: pricing, fallback model, timeout dan retry-nya. Nama yang tidak dikonfigurasi module akan gagal saat testing module di-compile. Model yang di-inject `@InjectModel()` juga ikut diganti:

```typescript
@@filename(test/assistant.e2e-spec)
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';

describe('the assistant', () => {
  let app: INestApplication;
  const model = new FakeModel();

  beforeAll(async () => {
    const moduleRef = await overrideModels(
      Test.createTestingModule({ imports: [AppModule] }),
      { default: model },
    ).compile();
    app = await moduleRef.createNestApplication().init();
  });

  afterAll(() => app.close());

  it('looks the order up before it answers', async () => {
    model.reply(
      { toolCalls: [{ name: 'find-order', input: { orderId: 'ord_123' } }] },
      (call) => {
        const order = call.toolResults[0].output as { status: string };
        return `Your order has ${order.status}.`;
      },
    );

    const response = await request(app.getHttpServer())
      .post('/assistant/questions')
      .send({ question: 'Where is ord_123?' })
      .expect(201);

    expect(response.body).toEqual({ answer: 'Your order has shipped.' });
    expect(model.calls.map((call) => call.tools)).toEqual([
      ['find-order'],
      ['find-order'],
    ]);
  });
});
```

Agent function berjalan sungguhan, dengan schema, guard dan filter-nya: kegagalan sebuah function sampai ke model sebagai hasil tool, yang dibaca test pada `toolResults` panggilan berikutnya:

```typescript
it('tells the model when there is no such order', async () => {
  model.reply(
    { toolCalls: [{ name: 'find-order', input: { orderId: 'ord_999' } }] },
    'I could not find that order.',
  );

  await request(app.getHttpServer())
    .post('/assistant/questions')
    .send({ question: 'Where is ord_999?' })
    .expect(201);

  expect(model.lastCall?.toolResults).toEqual([
    expect.objectContaining({
      toolName: 'find-order',
      output: 'There is no order ord_999',
    }),
  ]);
});
```

#### Testing agent functions

`callTool()` menjalankan agent function seperti tool call dari model, tanpa model: argumen divalidasi oleh schema-nya, scope-nya diperiksa, lalu guard, interceptor, pipe dan filter-nya, dan method-nya. Ia me-resolve dengan apa yang akan dibaca model, dan me-reject dengan `AiToolError` yang akan dibaca model tentang suatu kegagalan:

```typescript
@@filename(assistant/assistant.tools.spec)
import { Test, type TestingModule } from '@nestjs/testing';
import { AiModule } from '@nestjs/ai';
import { callTool, FakeModel } from '@nestjs/ai/testing';
import { OrdersModule } from '../orders/orders.module.js';
import { AssistantModule } from './assistant.module.js';

describe('change-address', () => {
  let moduleRef: TestingModule;
  const alice = { request: { user: { id: 'cus_alice' } } };
  const bob = { request: { user: { id: 'cus_bob' } } };

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        AiModule.forRoot({
          isGlobal: true,
          models: { default: new FakeModel() },
        }),
        OrdersModule,
        AssistantModule,
      ],
    }).compile();
  });

  afterAll(() => moduleRef.close());

  it("changes the address of the customer's own order", async () => {
    const address = { orderId: 'ord_123', address: '12 Whisker Lane, Leeds' };
    await expect(
      callTool(moduleRef, 'change-address', address, { caller: alice }),
    ).resolves.toEqual({ id: 'ord_123', address: '12 Whisker Lane, Leeds' });
  });

  it("refuses another customer's order", async () => {
    const address = { orderId: 'ord_123', address: '12 Whisker Lane, Leeds' };
    await expect(
      callTool(moduleRef, 'change-address', address, { caller: bob }),
    ).rejects.toThrow('Forbidden resource');
  });

  it('validates the address', async () => {
    const address = { orderId: 'ord_123', address: 'Leeds' };
    await expect(
      callTool(moduleRef, 'change-address', address, { caller: alice }),
    ).rejects.toThrow('Too small');
  });
});
```

`caller` sama seperti `caller` pada sebuah panggilan: sebuah `request`, seperti milik route, atau `user` dan `scopes`. `callTool()` menginisialisasi testing module jika belum diinisialisasi. Method yang juga melayani client MCP diuji sebagai tool MCP dengan [in-memory client](/mcp/testing) dari `@nestjs/mcp/testing`, yang panggilannya memiliki context type `'mcp'`.

Unit test memanggil method itu sendiri, dengan context yang dibutuhkan. Panggilan langsung melewati semua yang ada di sekitar method: schema, scope, dan enhancer. Refund pada [durable run](/ai/agents#run-agent-yang-durable) meneruskan `idempotencyKey` dari panggilannya ke payment provider:

```typescript
@@filename(refunds/refund.tools.spec)
import type { AgentFunctionContext } from '@nestjs/ai';
import { OrdersService } from '../orders/orders.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { RefundTools } from './refund.tools.js';

describe('RefundTools', () => {
  const orders = {
    findById: vi.fn().mockResolvedValue({
      id: 'ord_123',
      paymentId: 'pay_123',
      total: 4200,
    }),
  };
  const payments = { refund: vi.fn() };
  const tools = new RefundTools(
    orders as unknown as OrdersService,
    payments as unknown as PaymentsService,
  );
  const ctx = {
    idempotencyKey: 'refund-1:tool-1-call-2',
    signal: new AbortController().signal,
  } as AgentFunctionContext;

  it("refunds the order with the call's idempotency key", async () => {
    await expect(tools.refund({ orderId: 'ord_123' }, ctx)).resolves.toEqual({
      refunded: 'ord_123',
      amount: 4200,
    });
    expect(payments.refund).toHaveBeenCalledWith('pay_123', 4200, {
      idempotencyKey: 'refund-1:tool-1-call-2',
    });
  });

  it("doesn't refund an order that doesn't exist", async () => {
    orders.findById.mockResolvedValueOnce(undefined);
    await expect(tools.refund({ orderId: 'ord_999' }, ctx)).rejects.toThrow(
      'There is no order ord_999',
    );
  });
});
```

#### Testing streams

Fake model men-stream teksnya dalam chunk seukuran kata, sehingga stream terbaca seperti dari provider. Pada end-to-end test, response route chat adalah body server-sent events, yang event-nya adalah chunk dari UI message stream:

```typescript
it('streams the answer, with the tool call', async () => {
  model.reply(
    { toolCalls: [{ name: 'find-order', input: { orderId: 'ord_123' } }] },
    'Your order has shipped.',
  );

  const response = await request(app.getHttpServer())
    .post('/assistant/chat')
    .send({
      messages: [
        {
          id: 'msg_1',
          role: 'user',
          parts: [{ type: 'text', text: 'Where is ord_123?' }],
        },
      ],
    })
    .expect(200)
    .expect('content-type', 'text/event-stream');

  const chunks = response.text
    .split('\n\n')
    .filter((event) => event.startsWith('data: {'))
    .map((event) => JSON.parse(event.slice('data: '.length)));
  expect(chunks).toContainEqual(
    expect.objectContaining({
      type: 'tool-output-available',
      output: { id: 'ord_123', status: 'shipped', total: 4200 },
    }),
  );
  const text = chunks
    .filter((chunk) => chunk.type === 'text-delta')
    .map((chunk) => chunk.delta)
    .join('');
  expect(text).toBe('Your order has shipped.');
});
```

`streamError` menguji stream yang terputus setelah chunk pertamanya, `{{ '{' }} text: 'Your order', streamError: providerError(500) {{ '}' }}`: body kemudian diakhiri dengan chunk `error` yang berisi `An error occurred.`. Di luar HTTP, baca stream dari `streamText()` itu sendiri, sebagai `textStream`, atau promise `text`-nya.

#### Testing durable runs

Durable run diuji dengan workflows engine yang berjalan di dalam test, pada in-memory store-nya, dengan `ManualWorkflowClock` dan worker-nya dimatikan: `WorkflowWorker.drain()` menjalankan instance yang sudah waktunya, hingga tidak ada lagi yang dapat berjalan, sehingga test menentukan kapan run berlanjut:

```typescript
@@filename(refunds/refund-request.workflow.spec)
import { Test, type TestingModule } from '@nestjs/testing';
import { AiModule } from '@nestjs/ai';
import { FakeModel } from '@nestjs/ai/testing';
import { AiAgents } from '@nestjs/ai/workflows';
import {
  ManualWorkflowClock,
  WorkflowClient,
  WorkflowsModule,
  WorkflowWorker,
} from '@nestjs/workflows';
import { PaymentsService } from '../payments/payments.service.js';
import { RefundRequest } from './refund-request.workflow.js';
import { RefundsModule } from './refunds.module.js';

describe('RefundRequest', () => {
  let moduleRef: TestingModule;
  const payments = { refund: vi.fn() };
  const model = new FakeModel([
    { toolCalls: [{ name: 'find-order', input: { orderId: 'ord_123' } }] },
    { toolCalls: [{ name: 'refund', input: { orderId: 'ord_123' } }] },
    'Your order ord_123 is refunded.',
  ]);

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        WorkflowsModule.forRoot({
          clock: new ManualWorkflowClock(),
          worker: false,
        }),
        AiModule.forRoot({ isGlobal: true, models: { default: model } }),
        RefundsModule,
      ],
    })
      .overrideProvider(PaymentsService)
      .useValue(payments)
      .compile();
    await moduleRef.init();
  });

  afterAll(() => moduleRef.close());

  it('refunds the order once the support team approves', async () => {
    const workflows = moduleRef.get(WorkflowClient);
    const worker = moduleRef.get(WorkflowWorker);
    const agents = moduleRef.get(AiAgents);

    await workflows.start(
      RefundRequest,
      { email: 'Please refund ord_123', customerId: 'cus_alice' },
      { id: 'refund-1' },
    );
    await worker.drain();

    const [pending] = await agents.pendingApprovals('refund-1');
    expect(pending).toMatchObject({
      toolName: 'refund',
      input: { orderId: 'ord_123' },
    });
    expect(payments.refund).not.toHaveBeenCalled();

    await agents.approve(pending.key);
    await worker.drain();

    expect(payments.refund).toHaveBeenCalledTimes(1);
    expect(await workflows.getStatus('refund-1')).toMatchObject({
      status: 'completed',
      output: { text: 'Your order ord_123 is refunded.' },
    });
  });
});
```

Model call dan tool call yang dibuat run sebelum approval dibaca kembali dari journal saat run dilanjutkan: fake model dipanggil tiga kali secara keseluruhan. Untuk menguji restart, boot aplikasi kedua pada store yang sama, seperti yang ditunjukkan [Test crash recovery](/reliability/workflows#pengujian-pemulihan-dari-crash) untuk workflow mana pun.

#### Testing embeddings

`FakeEmbeddingModel` adalah fake model untuk [embedding call](/ai/embeddings): sebuah `EmbeddingModel` yang sebenarnya, yang menjawab setiap request provider dengan jawaban berikutnya dari daftar jawaban yang Anda berikan, dan merekam request tersebut. Ia tidak membuat vektor sendiri: sebuah jawaban memiliki satu vektor untuk setiap value dari request.

```typescript
@@filename(catalog/search.service.spec)
import { Test } from '@nestjs/testing';
import { AiModule } from '@nestjs/ai';
import { FakeEmbeddingModel, providerError } from '@nestjs/ai/testing';
import { ProductsRepository } from './products.repository.js';
import { SearchService } from './search.service.js';

describe('SearchService', () => {
  const products = { saveEmbeddings: vi.fn(), findNearest: vi.fn() };

  async function createSearch(model: FakeEmbeddingModel) {
    const moduleRef = await Test.createTestingModule({
      imports: [
        AiModule.forRoot({
          embeddingModels: { default: model },
          embeddingDefaults: {
            retry: { attempts: 2, backoff: { delay: 0 } },
          },
        }),
      ],
      providers: [
        SearchService,
        { provide: ProductsRepository, useValue: products },
      ],
    }).compile();
    return moduleRef.get(SearchService);
  }

  it('finds the products nearest to the search', async () => {
    const model = new FakeEmbeddingModel([{ embeddings: [[0.1, 0.2]] }]);
    const search = await createSearch(model);

    await search.search("my cat won't eat");

    expect(model.lastCall?.values).toEqual(["my cat won't eat"]);
    expect(products.findNearest).toHaveBeenCalledWith([0.1, 0.2], 10);
  });

  it('sends a failed request again, and only that one', async () => {
    const model = new FakeEmbeddingModel(
      [{ embeddings: [[1]] }, providerError(429), { embeddings: [[2]] }],
      { maxEmbeddingsPerCall: 1, supportsParallelCalls: false },
    );
    const search = await createSearch(model);
    const catalog = [
      { id: 'prd_1', description: 'Salmon pate' },
      { id: 'prd_2', description: 'Catnip mouse' },
    ];

    await search.index(catalog);

    expect(model.calls.map((call) => call.values)).toEqual([
      ['Salmon pate'],
      ['Catnip mouse'],
      ['Catnip mouse'],
    ]);
    expect(products.saveEmbeddings).toHaveBeenCalledWith(catalog, [[1], [2]]);
  });
});
```

Argumen kedua menentukan cara AI SDK memecah value, seperti model sebuah provider: di sini setiap value adalah request tersendiri, dan dikirim satu per satu, sehingga test mengetahui urutannya. Ia juga menerima `provider` dan `modelId`. Tanpanya, model tidak memiliki batas, dan `embedMany()` membuat satu request.

| Jawaban | Yang dilakukan model |
| --- | --- |
| `{{ '{' }} embeddings {{ '}' }}` | Menjawab dengan vektor, satu untuk setiap value dari request |
| Sebuah `Error` | Gagal dengan error tersebut, seperti request sebuah provider |
| Sebuah fungsi dari panggilan | Menjawab dengan nilai yang dikembalikannya, salah satu dari yang di atas, atau promise darinya |

Object jawaban juga menerima:

| Opsi | Fungsinya |
| --- | --- |
| `usage` | Token yang dilaporkan jawaban: `{{ '{' }} tokens {{ '}' }}`, 10 per value secara default |
| `delay` | Milidetik sebelum menjawab. Abort pada panggilan, dan timeout-nya, memotongnya |
| `warnings`, `providerMetadata`, `response` | Apa yang ditambahkan provider pada vektornya |

Jika diberi fungsi sebagai pengganti daftar, `new FakeEmbeddingModel((call) => ...)` menjawab setiap request dengan fungsi tersebut, yang cocok untuk test yang tidak mempermasalahkan cara value dipecah. `reply(...answers)` menambahkan jawaban setelah jawaban yang belum terpakai, dan `fakeEmbeddingModel(...answers)` sama dengan `new FakeEmbeddingModel(answers)`. Request yang tidak memiliki sisa jawaban akan gagal: `FakeEmbeddingModel: no answer left for call 3. Give it more answers.`

`calls` mendaftar apa yang diterima model, masing-masing dengan `values` dan `options`-nya, yaitu call options tingkat provider milik AI SDK seperti `abortSignal`, `headers` dan `providerOptions`, dan `lastCall` adalah yang terakhir.

`overrideEmbeddingModels()` melakukan untuk embedding model apa yang dilakukan `overrideModels()` untuk language model: ia menempatkan fake model sebagai pengganti model milik aplikasi, berdasarkan nama, dan mempertahankan sisa definisinya, yaitu pengaturan dan pricing-nya. Nama yang tidak dikonfigurasi module akan gagal saat testing module di-compile. Model yang di-inject `@InjectEmbeddingModel()` juga ikut diganti:

```typescript
@@filename(test/search.e2e-spec)
import { Test } from '@nestjs/testing';
import {
  FakeEmbeddingModel,
  overrideEmbeddingModels,
} from '@nestjs/ai/testing';
import { AppModule } from '../src/app.module.js';

const model = new FakeEmbeddingModel(({ values }) => ({
  embeddings: values.map(() => [0.1, 0.2]),
}));

const moduleRef = await overrideEmbeddingModels(
  Test.createTestingModule({ imports: [AppModule] }),
  { default: model },
).compile();
```

Untuk mengganti language model dalam test yang sama, teruskan hasil `overrideEmbeddingModels()` ke `overrideModels()`.
