import { template as verifiedOrderPayment } from './verified-order-payment'
import { template as formSubmission } from './form-submission'
import { template as internationalQuoteConfirmation } from './international-quote-confirmation'
import { template as internationalQuoteReady } from './international-quote-ready'
import { template as orderStatusUpdate } from './order-status-update'
import type { ComponentType } from 'react'

export interface TemplateEntry {
  component: ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  displayName?: string
  previewData?: Record<string, any>
  /** Fixed recipient — overrides caller-provided recipientEmail when set. */
  to?: string
}

/**
 * Template registry — maps template names to their React Email components.
 * Import and register new templates here after creating them in this directory.
 *
 * Example:
 *   import { template as welcomeTemplate } from './welcome'
 *   // then add to TEMPLATES: 'welcome': welcomeTemplate
 */
export const TEMPLATES: Record<string, TemplateEntry> = {
  'form-submission': formSubmission,
  'verified-order-payment': verifiedOrderPayment,
  'international-quote-confirmation': internationalQuoteConfirmation,
  'international-quote-ready': internationalQuoteReady,
  'order-status-update': orderStatusUpdate,
}
