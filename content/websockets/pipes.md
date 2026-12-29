### Pipes

Tidak ada perbedaan mendasar antara [pipe biasa](/pipes) dan pipe WebSocket. Satu-satunya perbedaan adalah alih-alih melempar `HttpException`, Anda harus melempar `WsException`. Hanya `WsException` yang sampai ke klien dengan pesannya sendiri. Exception lainnya, termasuk `BadRequestException` yang secara bawaan dilempar oleh pipe validasi bawaan, dilaporkan ke klien sebagai `'Internal server error'`.

> info **Petunjuk** Class `WsException` diekspos dari package `@nestjs/websockets`.

#### Mengikat pipe

Contoh berikut menggunakan pipe cakupan method yang diinstansiasi secara manual. Seperti pada aplikasi berbasis HTTP, Anda juga dapat menggunakan pipe cakupan gateway (yaitu mendekorasi class gateway dengan `@UsePipes()`). Pipe global yang didaftarkan dengan `app.useGlobalPipes()` atau token `APP_PIPE` juga berlaku untuk gateway.

```typescript
@@filename()
@UsePipes(new ValidationPipe({ exceptionFactory: (errors) => new WsException(errors) }))
@SubscribeMessage('events')
handleEvent(client: Client, data: unknown): WsResponse<unknown> {
  const event = 'events';
  return { event, data };
}
@@switch
@UsePipes(new ValidationPipe({ exceptionFactory: (errors) => new WsException(errors) }))
@SubscribeMessage('events')
handleEvent(client, data) {
  const event = 'events';
  return { event, data };
}
```

Pipe cakupan method, gateway, dan global dijalankan untuk setiap parameter pada message handler. Untuk mentransformasi atau memvalidasi payload pesan saja, ikat pipe di tingkat parameter sebagai gantinya, misalnya `@MessageBody(new ParseIntPipe())` atau `@MessageBody('id', ParseIntPipe)`.

#### Validasi berbasis schema

Seperti decorator parameter HTTP, `@MessageBody()` menerima objek opsi dengan property `schema`. Schema dapat berasal dari library apa pun yang kompatibel dengan [Standard Schema](https://standardschema.dev/), seperti Zod, Valibot, atau ArkType. `StandardSchemaValidationPipe` bawaan memvalidasi payload terhadap schema tersebut, dan meneruskan parameter tanpa schema tanpa perubahan. Lihat [Validasi berbasis schema](/application/validation#validasi-berbasis-schema) untuk detailnya.

```typescript
@@filename()
@UsePipes(
  new StandardSchemaValidationPipe({
    exceptionFactory: (issues) => new WsException(issues),
  }),
)
@SubscribeMessage('events')
handleEvent(@MessageBody({ schema: createEventSchema }) data: CreateEventDto) {
  return data;
}
@@switch
@UsePipes(
  new StandardSchemaValidationPipe({
    exceptionFactory: (issues) => new WsException(issues),
  }),
)
@Bind(MessageBody({ schema: createEventSchema }))
@SubscribeMessage('events')
handleEvent(data) {
  return data;
}
```

Untuk mengekstrak satu property dan memvalidasinya, teruskan kunci property terlebih dahulu: `@MessageBody('id', {{ '{' }} schema: z.number() {{ '}' }})`.
