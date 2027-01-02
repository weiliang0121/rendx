export function flowSource(variant: 0 | 1, compact: boolean) {
  const success = `flowchart ${compact ? 'TD' : 'LR'}\n  A[提交订单] --> B{支付成功？}\n  B -->|是| C[仓库发货]\n  C --> D[确认收货]`;
  return variant ? success + '\n  B -->|否| E[关闭订单]\n  E --> F[释放库存]' : success;
}
