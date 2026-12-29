### Interceptor

Tidak ada perbedaan antara [interceptor biasa](/interceptors) dan interceptor WebSocket. Contoh berikut menggunakan interceptor dengan scope method yang diinstansiasi secara manual. Seperti pada aplikasi berbasis HTTP, Anda juga dapat menggunakan interceptor dengan scope gateway (yaitu, mendekorasi class gateway dengan `@UseInterceptors()`). Interceptor global yang didaftarkan dengan `app.useGlobalInterceptors()` atau token `APP_INTERCEPTOR` juga berlaku untuk gateway.

```typescript
@@filename()
@UseInterceptors(new TransformInterceptor())
@SubscribeMessage('events')
handleEvent(client: Client, data: unknown): WsResponse<unknown> {
  const event = 'events';
  return { event, data };
}
@@switch
@UseInterceptors(new TransformInterceptor())
@SubscribeMessage('events')
handleEvent(client, data) {
  const event = 'events';
  return { event, data };
}
```
