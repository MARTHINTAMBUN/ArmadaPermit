import { useId, type Dispatch, type SetStateAction } from 'react';
import { CHECKLIST, GROUPS } from '../data/checklist';
import { checklistSummary, crewAbsent } from '../lib/workflow';
import type { Condition, Permit, ReviewItem } from '../types';
import ImageUpload from './ImageUpload';
interface Props { value: Permit['checklist']; onChange?: Dispatch<SetStateAction<Permit['checklist']>>; readOnly?: boolean; reviewItems?: Record<number, ReviewItem>; onReviewChange?: (items: Record<number, ReviewItem>) => void; onImageBusyChange?: (id: number, busy: boolean) => void; disabled?: boolean }
const priorities = { green: 'Hijau · Wajib OK', yellow: 'Kuning · Bersyarat', blue: 'Biru · Opsional' };
export default function ChecklistEditor({ value, onChange, readOnly = false, reviewItems, onReviewChange, onImageBusyChange, disabled = false }: Props) {
  const instanceId = useId();
  const summary = checklistSummary(value);
  const reviewing = Boolean(reviewItems && onReviewChange);
  const updateReview = (id: number, patch: Partial<ReviewItem>) => onReviewChange?.({ ...reviewItems, [id]: { condition: '', note: '', checked: false, exceptionAccepted: false, ...reviewItems?.[id], ...patch } });
  return <div className="stack">
    <div className="checklist-legend"><span className="priority priority-green">Hijau: wajib diperiksa dan OK</span><span className="priority priority-yellow">Kuning: pengecualian perlu alasan dan persetujuan</span><span className="priority priority-blue">Biru: opsional, tidak memblokir</span></div>
    <div className="checklist-progress"><div><strong>{summary.filled} / {summary.total} item terisi</strong><span className="muted">{summary.ok} OK · {summary.notOk} NOT OK · {summary.na} N/A</span></div><progress max={summary.total} value={summary.filled} aria-label="Progress pengisian checklist" /></div>
    <p className="muted text-sm">Warna label menunjukkan prioritas, bukan hasil. Kelompok C hanya referensi dan tidak menghambat pengajuan. N/A tidak tersedia untuk item hijau.</p>
    {Object.entries(GROUPS).map(([group, details]) => <section key={group} className="panel checklist-group"><div className="panel-header"><div><h3>{group}. {details.title}</h3>{details.tag && <p className="muted text-sm">{details.tag}</p>}</div><span className="muted text-sm">{CHECKLIST.filter(item => item.group === group).length} item</span></div>
      {CHECKLIST.filter(item => item.group === group).map(item => {
        const result = value[item.id] || { condition: '', note: '' };
        const review = reviewItems?.[item.id];
        const absent = crewAbsent(item, result);
        // Only legal vehicle/driver papers may come from a stored file; every other photo is captured live.
        const fromFile = item.document === 'STNK' || item.document === 'KIR' || item.document === 'SIM';
        const vendorIssue = item.priority === 'green' ? Boolean(result.condition && result.condition !== 'OK') : item.priority === 'yellow' && Boolean(result.condition && result.condition !== 'OK' && !result.note.trim());
        const exception = item.priority === 'yellow' && (result.condition !== 'OK' || review?.condition !== 'OK');
        return <div className="checklist-item" key={item.id}>
          <div className="checklist-item-header">
            <div className="checklist-item-title">
              <span className="item-number">{item.id.toString().padStart(2, '0')}</span>
              <div><h4>{item.title}</h4><span className={`priority priority-${item.priority}`}>{priorities[item.priority]}</span><p className="muted text-sm">Metode: {item.method}</p>{item.reference && <p className="reference-note">{item.reference}</p>}</div>
            </div>
            <ImageUpload
              label={item.document ? `Foto ${item.document}` : `Foto item #${item.id}`}
              required={Boolean(item.document) && !absent}
              sourceMode={fromFile ? 'file' : 'camera'}
              maxStoredKB={item.document ? 100 : 40}
              value={result.image}
              readOnly={readOnly || reviewing || !onChange}
              disabled={disabled}
              onBusyChange={busy => onImageBusyChange?.(item.id, busy)}
              onChange={image => onChange?.(current => {
                const next = { ...current[item.id] };
                if (image) next.image = image;
                else delete next.image;
                return { ...current, [item.id]: next };
              })}
            />
          </div>
          <div className="checklist-item-controls">
            <fieldset disabled={readOnly || reviewing || disabled}><legend>{reviewing ? 'Kondisi dari vendor' : 'Kondisi pemeriksaan'}</legend><div className="condition-options">{(['OK', 'NOT OK', 'N/A'] as Condition[]).map(condition => <label key={condition} className={`condition-option ${result.condition === condition ? 'selected' : ''}`}><input type="radio" name={`${instanceId}-vendor-item-${item.id}`} value={condition} checked={result.condition === condition} disabled={readOnly || reviewing || disabled || (item.priority === 'green' && condition === 'N/A')} onChange={() => onChange?.(current => ({ ...current, [item.id]: { ...current[item.id], condition } }))}/>{condition}</label>)}</div></fieldset>
            <label className="field"><span>Catatan vendor{item.priority === 'yellow' && result.condition && result.condition !== 'OK' ? ' *' : ''}</span><textarea rows={2} value={result.note} readOnly={readOnly || reviewing || disabled} placeholder={readOnly || reviewing ? 'Tidak ada catatan' : absent ? 'Jelaskan bahwa tidak ada kernet pada armada ini' : 'Temuan atau alasan pengecualian'} onChange={event => { const note = event.target.value; onChange?.(current => ({ ...current, [item.id]: { ...current[item.id], note } })); }}/></label>
          </div>
          {absent && <p className="muted text-sm">N/A berarti tidak ada kernet pada armada ini. Foto tidak diminta, tetapi alasan wajib diisi dan reviewer harus menyetujui pengecualian.</p>}
          {vendorIssue && <p className="field-error">{item.priority === 'green' ? 'Item wajib harus OK sebelum pengajuan dapat lolos.' : 'Isi alasan untuk kondisi NOT OK atau N/A.'}</p>}
          {reviewItems && !reviewing && <div className="review-controls"><h5>Hasil cross-check reviewer</h5><dl className="info-list"><div><dt>Kondisi reviewer</dt><dd>{review?.condition || 'Tidak diperiksa'}</dd></div><div><dt>Cross-check</dt><dd>{review?.checked ? 'Sudah diperiksa' : 'Belum diperiksa'}</dd></div><div><dt>Catatan reviewer</dt><dd>{review?.note || 'Tidak ada catatan'}</dd></div>{item.priority === 'yellow' && <div><dt>Pengecualian</dt><dd>{review?.exceptionAccepted ? 'Disetujui reviewer' : 'Tidak ada persetujuan pengecualian'}</dd></div>}</dl></div>}
          {reviewing && <div className="review-controls"><h5>Cross-check reviewer</h5><div className="grid-2"><label className="field"><span>Hasil reviewer #{item.id}</span><select value={review?.condition || ''} onChange={event => updateReview(item.id, { condition: event.target.value as Condition, exceptionAccepted: false })}><option value="">Pilih hasil</option><option>OK</option><option>NOT OK</option>{item.priority !== 'green' && <option>N/A</option>}</select></label><label className="field"><span>Catatan reviewer #{item.id}{exception ? ' *' : ''}</span><textarea rows={2} value={review?.note || ''} onChange={event => updateReview(item.id, { note: event.target.value })}/></label></div><label className="checkbox-label"><input type="checkbox" checked={review?.checked || false} onChange={event => updateReview(item.id, { checked: event.target.checked })}/>Saya telah memeriksa item #{item.id}{item.priority === 'blue' ? ' (opsional)' : ''}</label>{exception && <label className="checkbox-label"><input type="checkbox" checked={review?.exceptionAccepted || false} onChange={event => updateReview(item.id, { exceptionAccepted: event.target.checked })}/>Saya menyetujui pengecualian item #{item.id} berdasarkan catatan di atas</label>}{item.priority === 'green' && review?.condition && review.condition !== 'OK' && <p className="field-error">Approval diblokir: hasil item wajib bukan OK.</p>}</div>}
        </div>;
      })}
    </section>)}
  </div>;
}
