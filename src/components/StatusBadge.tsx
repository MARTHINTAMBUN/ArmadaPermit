import { STATUS_LABELS, type Status } from '../types';
export default function StatusBadge({ status }: { status: Status }) { return <span className={`status-badge status-${status}`}>{STATUS_LABELS[status]}</span>; }
