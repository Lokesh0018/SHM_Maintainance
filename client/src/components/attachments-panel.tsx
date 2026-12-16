import {
  ATTACHMENT_MAX_BYTES,
  type AttachmentDto,
  type AttachmentEntityType,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileUp, Loader2, Paperclip, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from './confirm-dialog';
import { Button } from './ui/button';
import { ApiError, api, uploadFile } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Files attached to a record. Downloads go through the authenticated API; types are verified server-side. */
export function AttachmentsPanel({
  entityType,
  entityId,
  canWrite,
}: {
  entityType: AttachmentEntityType;
  entityId: string;
  canWrite: boolean;
}) {
  const qc = useQueryClient();
  const key = ['attachments', entityType, entityId];
  const q = useQuery({
    queryKey: key,
    queryFn: () =>
      api.get<AttachmentDto[]>(`/attachments?entityType=${entityType}&entityId=${entityId}`),
  });
  const input = useRef<HTMLInputElement>(null);
  const [removing, setRemoving] = useState<AttachmentDto | null>(null);

  const upload = useMutation({
    mutationFn: (file: File) => {
      if (file.size > ATTACHMENT_MAX_BYTES)
        throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Files can be at most 15 MB.');
      const form = new FormData();
      form.append('entityType', entityType);
      form.append('entityId', entityId);
      form.append('file', file);
      return uploadFile<AttachmentDto>('/attachments', form);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key });
      toast.success('File attached');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Upload failed'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete<undefined>(`/attachments/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key });
      setRemoving(null);
    },
  });

  return (
    <div>
      {canWrite && (
        <div className="mb-3 flex items-center gap-2">
          <input
            ref={input}
            type="file"
            className="sr-only"
            aria-label="Choose a file to attach"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.docx,.zip,.csv,.txt"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload.mutate(f);
              e.target.value = '';
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={upload.isPending}
            onClick={() => input.current?.click()}
          >
            {upload.isPending ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <FileUp aria-hidden />
            )}{' '}
            Attach file
          </Button>
          <span className="text-xs text-muted-foreground">
            PDF, images, Office, ZIP, CSV or text · max 15 MB
          </span>
        </div>
      )}
      {q.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (q.data?.length ?? 0) === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Paperclip className="size-4" aria-hidden /> No files attached.
        </p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border">
          {q.data?.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{a.fileName}</span>
                <span className="block text-xs text-muted-foreground">
                  {size(a.sizeBytes)} · {formatDateTime(a.createdAt)}
                  {a.uploadedBy && ` · ${a.uploadedBy}`}
                </span>
              </span>
              <Button asChild size="icon-sm" variant="ghost">
                <a
                  href={`/api/v1/attachments/${a.id}/download`}
                  aria-label={`Download ${a.fileName}`}
                >
                  <Download />
                </a>
              </Button>
              {canWrite && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove ${a.fileName}`}
                  onClick={() => setRemoving(a)}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.fileName ?? 'file'}?`}
        description="It will no longer be listed or downloadable. The removal is recorded in the audit log."
        confirmLabel="Remove"
        tone="danger"
        pending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </div>
  );
}
