import * as React from 'react';
import * as Primitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;
export const DialogContent = React.forwardRef<React.ElementRef<typeof Primitive.Content>, React.ComponentPropsWithoutRef<typeof Primitive.Content>>(({ className, children, ...props }, ref) => <Primitive.Portal><Primitive.Overlay className="dialog-overlay" /><Primitive.Content ref={ref} className={cn('dialog-content', className)} {...props}>{children}<Primitive.Close className="dialog-x" aria-label="Tutup dialog"><X size={20}/></Primitive.Close></Primitive.Content></Primitive.Portal>);
DialogContent.displayName = 'DialogContent';
export function DialogHeader({ children, className, ...props }: React.HTMLAttributes<HTMLDivElement>) { return <div className={cn('dialog-header', className)} {...props}>{children}</div>; }
export function DialogFooter({ children, className, ...props }: React.HTMLAttributes<HTMLDivElement>) { return <div className={cn('dialog-footer', className)} {...props}>{children}</div>; }
export const DialogTitle = Primitive.Title;
export const DialogDescription = Primitive.Description;
