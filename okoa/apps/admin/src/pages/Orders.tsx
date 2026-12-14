import {
  formatMoney,
  formatPhone,
  ORDER_PAYMENT_WINDOW_MINUTES,
  ORDER_STATUSES,
  SETTLEMENT_METHOD_LABEL,
  type OrderStatus,
} from '@okoa/shared';
import { useSearchParams } from 'react-router';
import { Badge, PageHeader, Pager, Spinner } from '../components/ui';
import { formatDateTime, ORDER_LABEL, ORDER_TONE } from '../format';
import { useOrders } from '../queries';

const isStatus = (v: string | null): v is OrderStatus => !!v && (ORDER_STATUSES as readonly string[]).includes(v);

export function Orders() {
  const [params, setParams] = useSearchParams();
  const statusParam = params.get('status');
  const status = isStatus(statusParam) ? statusParam : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const orders = useOrders({ status, page });

  const update = (next: { status?: string; page?: number }) => {
    const p = new URLSearchParams();
    const s = 'status' in next ? next.status : status;
    if (s) p.set('status', s);
    if (next.page && next.page > 1) p.set('page', String(next.page));
    setParams(p, { replace: true });
  };

  const rows = orders.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Shop orders"
        subtitle={`Parts and service orders placed with partner businesses. Orders paid in the app reach the shop once paid and are dropped if not paid within ${ORDER_PAYMENT_WINDOW_MINUTES} minutes. Shops that do not answer within 24 hours are cancelled automatically.`}
      />

      <div className="toolbar">
        <select
          className="select"
          value={status ?? ''}
          onChange={(e) => update({ status: e.target.value || undefined })}
        >
          <option value="">All statuses</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {ORDER_LABEL[s]}
            </option>
          ))}
        </select>
      </div>

      <div className="card">
        {orders.isPending ? (
          <div className="empty">
            <Spinner />
          </div>
        ) : rows.length === 0 ? (
          <div className="empty">No orders match.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Status</th>
                  <th>Items</th>
                  <th>Shop</th>
                  <th>Driver</th>
                  <th style={{ textAlign: 'right' }}>Total</th>
                  <th>Payment</th>
                  <th style={{ textAlign: 'right' }}>Fee</th>
                  <th>Placed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <div className="cell-title nowrap">{o.code}</div>
                      <div className="muted small">{o.fulfilment === 'delivery' ? 'Delivery' : 'Pickup'}</div>
                    </td>
                    <td>
                      <Badge tone={ORDER_TONE[o.status]}>{ORDER_LABEL[o.status]}</Badge>
                    </td>
                    <td style={{ maxWidth: 280 }}>{o.summary}</td>
                    <td>{o.providerName}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatPhone(o.customerPhone)}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{formatMoney(o.total, 'UGX')}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {SETTLEMENT_METHOD_LABEL[o.paymentMethod]}
                      {o.paymentMethod === 'mobile_money' ? (
                        <div className="muted small">{o.paidAt ? 'Paid' : 'Not paid'}</div>
                      ) : null}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {o.serviceFee ? formatMoney(o.serviceFee, 'UGX') : <span className="muted">—</span>}
                    </td>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                      {formatDateTime(o.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {orders.data ? (
          <Pager
            page={orders.data.page}
            pageSize={orders.data.pageSize}
            total={orders.data.total}
            onPage={(p) => update({ page: p })}
          />
        ) : null}
      </div>
    </div>
  );
}
