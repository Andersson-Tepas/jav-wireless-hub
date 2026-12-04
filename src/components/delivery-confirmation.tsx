import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { buttonVariants } from '@/components/ui/button';
import { settingsQuery } from '@/lib/catalog';
import { deliveryConfirmation } from '@/lib/delivery-confirmation';
export function DeliveryConfirmation({ name, order, delivery, verified }: { name: string; order: string; delivery: string; verified: boolean }) {
  const { data: settings } = useQuery(settingsQuery);
  const message = deliveryConfirmation(name, order, delivery, verified);
  const number = settings?.['whatsapp']?.replace(/\D/g, '');
  const contactText = delivery === 'pickup' ? `Order ${order}: confirm store pickup / confirmar recogida` : `Order ${order}: arrange delivery quote based on destination, weight and dimensions / coordinar cotización de envío`;
  return <section className="mt-4 rounded-lg border border-border bg-surface p-4 text-sm"><h3 className="font-bold text-primary">{message.title}</h3><p className="mt-2">{message.en}</p><p lang="es" className="mt-2 text-muted-foreground">{message.es}</p>{verified && (number ? <a className={`${buttonVariants({ variant: 'outline' })} mt-3 w-full whitespace-normal text-center`} href={`https://wa.me/${number}?text=${encodeURIComponent(contactText)}`} target="_blank" rel="noreferrer">{delivery === 'pickup' ? 'Contact JAV Wireless · Confirm pickup' : 'Contact JAV Wireless to arrange delivery'}</a> : <Link to="/contacto" className={`${buttonVariants({ variant: 'outline' })} mt-3`}>Contact JAV Wireless</Link>)}</section>;
}
