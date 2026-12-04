import * as React from 'react';
import { Html, Head, Body, Container, Heading, Text, Link, Preview } from '@react-email/components';
import { deliveryConfirmation } from '../delivery-confirmation';
import type { TemplateEntry } from './registry';
function VerifiedOrderPayment({ name = '', reference = '', delivery = 'pickup', total = '', contactUrl = '' }: { name?: string; reference?: string; delivery?: string; total?: string; contactUrl?: string }) {
  const copy = deliveryConfirmation(name, reference, delivery, true);
  return <Html lang="en"><Head /><Preview>Payment verified · {reference} · JAV Wireless</Preview><Body><Container><Heading>{copy.title}</Heading><Text>Order / Pedido: <strong>{reference}</strong> · {total} USD</Text><Text>{copy.en}</Text><Text lang="es">{copy.es}</Text><Link href={contactUrl}>{delivery === 'pickup' ? 'Contact JAV Wireless · Confirm pickup / Confirmar recogida' : 'Contact JAV Wireless to arrange delivery / Coordinar entrega'}</Link></Container></Body></Html>;
}
export const template = { component: VerifiedOrderPayment, subject: (d: Record<string, any>) => `Payment verified / Pago verificado — ${d['reference'] ?? ''}`, displayName: 'Verified order payment' } satisfies TemplateEntry;
