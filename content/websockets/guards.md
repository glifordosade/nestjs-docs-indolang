### Guard

Tidak ada perbedaan mendasar antara guard WebSocket dan [guard aplikasi HTTP biasa](/guards). Satu-satunya perbedaan adalah alih-alih melempar `HttpException`, Anda harus melempar `WsException`. Jika sebuah guard mengembalikan `false`, Nest melempar `WsException` dengan pesan `'Forbidden resource'`.

> info **Petunjuk** Class `WsException` diekspos dari package `@nestjs/websockets`.

#### Mengikat guard

Contoh berikut menggunakan guard dengan scope method. Seperti pada aplikasi berbasis HTTP, Anda juga dapat menggunakan guard dengan scope gateway (yaitu, mendekorasi class gateway dengan `@UseGuards()`). Guard global yang didaftarkan dengan `app.useGlobalGuards()` atau token `APP_GUARD` juga berlaku untuk gateway.

```typescript
@@filename()
@UseGuards(AuthGuard)
@SubscribeMessage('events')
handleEvent(client: Client, data: unknown): WsResponse<unknown> {
  const event = 'events';
  return { event, data };
}
@@switch
@UseGuards(AuthGuard)
@SubscribeMessage('events')
handleEvent(client, data) {
  const event = 'events';
  return { event, data };
}
```
