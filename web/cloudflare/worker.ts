import { getContext } from '@axion402/backend';
import app from 'vinext/server/fetch-handler';

export default {
  fetch(...args: Parameters<typeof app.fetch>) {
    return app.fetch(...args);
  },
  async scheduled() {
    const context = await getContext();
    const result = await context.orders.reconcileOpen();
    const webhooks = await context.orders.flushWebhooks(50);
    console.log(JSON.stringify({ event: 'orders_reconciled', ...result, webhooks }));
  },
};
