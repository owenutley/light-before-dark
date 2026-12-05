import type {
  CommentResponse,
  ErrorResponse,
  FinishRequest,
  FinishResponse,
  InitResponse,
  StartResponse,
} from '../../shared/api';

const isError = (value: unknown): value is ErrorResponse =>
  typeof value === 'object' &&
  value !== null &&
  'status' in value &&
  value.status === 'error';

const call = async <T>(path: string, body?: unknown): Promise<T> => {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  // response.json() is untyped; the server routes share these types with us.
  const data = await response.json();
  if (!response.ok || isError(data)) {
    throw new Error(
      isError(data) ? data.message : `Request failed (${response.status})`
    );
  }
  const typed: T = data;
  return typed;
};

export const fetchInit = (): Promise<InitResponse> =>
  call<InitResponse>('/api/init');
export const startRun = (): Promise<StartResponse> =>
  call<StartResponse>('/api/start', {});
export const finishRun = (request: FinishRequest): Promise<FinishResponse> =>
  call<FinishResponse>('/api/finish', request);
export const postComment = (): Promise<CommentResponse> =>
  call<CommentResponse>('/api/comment', {});
