import { supabase } from '@/lib/supabase';
import type { PreparedImage } from '@/services/media.service';
import { base64ToArrayBuffer } from '@/utils/base64';
import { generateId } from '@/utils/id';

const POST_IMAGES_BUCKET = 'post-images';

export type FeedPost = {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string | null;
  authorAvatarUrl: string | null;
  content: string;
  imagePath: string | null;
  imageUrl: string | null;
  visibility: 'public' | 'friends';
  createdAt: string;
  reactionCount: number;
  commentCount: number;
  reactedByMe: boolean;
};

export type PostComment = {
  id: string;
  postId: string;
  authorId: string | null;
  authorUsername: string | null;
  authorDisplayName: string | null;
  authorAvatarUrl: string | null;
  content: string | null;
  createdAt: string;
  parentId: string | null;
  isDeleted: boolean;
};

async function getCurrentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();

  if (error || !data.session) {
    throw new Error('Session expired. Sign in again.');
  }

  return data.session.user.id;
}

function parseCount(value: unknown): number {
  if (typeof value === 'number') return value;

  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  return 0;
}

export function getPostImageUrl(path: string | null | undefined): string | null {
  if (!path) return null;

  const { data } = supabase.storage.from(POST_IMAGES_BUCKET).getPublicUrl(path);

  return data?.publicUrl ?? null;
}

function mapFeedPost(raw: unknown): FeedPost {
  const row = raw as Record<string, unknown>;
  const imagePath = (row.image_path as string | null) ?? null;

  return {
    id: String(row.id),
    authorId: String(row.author_id),
    authorUsername: String(row.author_username),
    authorDisplayName: (row.author_display_name as string | null) ?? null,
    authorAvatarUrl: (row.author_avatar_url as string | null) ?? null,
    content: String(row.content ?? ''),
    imagePath,
    imageUrl: (row.image_url as string | null) ?? getPostImageUrl(imagePath),
    visibility: row.visibility as FeedPost['visibility'],
    createdAt: String(row.created_at),
    reactionCount: parseCount(row.reaction_count),
    commentCount: parseCount(row.comment_count),
    reactedByMe: Boolean(row.reacted_by_me),
  };
}

function mapPostComment(raw: unknown): PostComment {
  const row = raw as Record<string, unknown>;

  return {
    id: String(row.id),
    postId: String(row.post_id),
    authorId: (row.author_id as string | null) ?? null,
    authorUsername: (row.author_username as string | null) ?? null,
    authorDisplayName: (row.author_display_name as string | null) ?? null,
    authorAvatarUrl: (row.author_avatar_url as string | null) ?? null,
    content: (row.content as string | null) ?? null,
    createdAt: String(row.created_at),
    parentId: (row.parent_id as string | null) ?? null,
    isDeleted: Boolean(row.is_deleted),
  };
}

/** Erreur métier du module actualités, porte un code stable côté consommateur. */
export class NewsError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'NewsError';
  }
}

/** Retourne un message d'erreur lisible à partir d'une erreur serveur. */
export function getNewsErrorMessage(error: unknown): string {
  let message = '';

  if (typeof error === 'string') {
    message = error;
  } else if (error instanceof Error) {
    message = error.message;
  } else if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof (error as { message?: unknown }).message === 'string'
  ) {
    message = (error as { message: string }).message;
  }

  if (message.includes('not_authenticated')) {
    return 'Sign in to post or interact.';
  }

  if (message.includes('empty_post')) {
    return 'The post cannot be empty.';
  }

  if (message.includes('content_too_long')) {
    return 'The content is too long.';
  }

  if (message.includes('invalid_visibility')) {
    return 'Invalid visibility.';
  }

  if (message.includes('invalid_image_path')) {
    return 'Invalid image.';
  }

  if (message.includes('post_not_found')) {
    return 'Post not found.';
  }

  if (message.includes('forbidden_own_comment')) {
    return "You can't report your own comment.";
  }

  if (message.includes('forbidden')) {
    return 'You do not have permission to do that.';
  }

  if (message.includes('invalid_content')) {
    return 'Invalid content.';
  }

  if (message.includes('invalid_reason')) {
    return 'Invalid report reason.';
  }

  if (message.includes('rate_limited_report')) {
    return 'You have reported too many times. Try again later.';
  }

  if (message.includes('rate_limited')) {
    return 'You have posted too many times. Try again in a moment.';
  }

  if (message.includes('comment_not_found')) {
    return 'This comment is no longer available.';
  }

  return 'An error occurred. Try again.';
}

/** Récupère le fil d'actualité. */
export async function getFeed(
  limit = 20,
  before?: string
): Promise<FeedPost[]> {
  const { data, error } = await supabase.rpc('get_feed', {
    p_limit: limit,
    p_before: before ?? null,
  });

  if (error) {
    throw new Error(getNewsErrorMessage(error));
  }

  return ((data ?? []) as unknown[]).map(mapFeedPost);
}

/** Publie un nouveau post. */
export async function createPost({
  content,
  image,
  visibility = 'public',
}: {
  content: string;
  image?: PreparedImage | null;
  visibility?: FeedPost['visibility'];
}): Promise<string> {
  const userId = await getCurrentUserId();
  let imagePath: string | null = null;

  if (image) {
    imagePath = `${userId}/${generateId()}.jpg`;

    const { error: uploadError } = await supabase.storage
      .from(POST_IMAGES_BUCKET)
      .upload(imagePath, base64ToArrayBuffer(image.base64), {
        contentType: 'image/jpeg',
        upsert: false,
      });

    if (uploadError) {
      throw new Error('Unable to publish the photo.');
    }
  }

  const { data, error } = await supabase.rpc('create_post', {
    p_content: content,
    p_image_path: imagePath,
    p_visibility: visibility,
  });

  if (error || data == null) {
    if (imagePath) {
      try {
        await supabase.storage.from(POST_IMAGES_BUCKET).remove([imagePath]);
      } catch {
        // Erreur ignorée : le nettoyage est une meilleure effort.
      }
    }

    if (error) {
      throw new Error(getNewsErrorMessage(error));
    }

    throw new Error(getNewsErrorMessage(null));
  }

  return String(data);
}

/** Supprime un post. */
export async function deletePost(postId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_post', {
    p_post_id: postId,
  });

  if (error) {
    throw new Error(getNewsErrorMessage(error));
  }
}

/** Active ou désactive sa réaction sur un post. */
export async function toggleReaction(postId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('toggle_reaction', {
    p_post_id: postId,
  });

  if (error) {
    throw new Error(getNewsErrorMessage(error));
  }

  return Boolean(data);
}

/** Ajoute un commentaire à un post. */
export async function addComment(
  postId: string,
  content: string,
  parentId?: string | null
): Promise<string> {
  const { data, error } = await supabase.rpc('add_comment', {
    p_post_id: postId,
    p_content: content,
    p_parent_id: parentId ?? null,
  });

  if (error) {
    const rawMessage = error.message ?? '';

    if (typeof rawMessage === 'string' && rawMessage.includes('rate_limited')) {
      throw new Error('You have commented too many times. Try again in a moment.');
    }

    throw new Error(getNewsErrorMessage(error));
  }

  return String(data);
}

/** Supprime un commentaire. */
export async function deleteComment(commentId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_comment', {
    p_comment_id: commentId,
  });

  if (error) {
    throw new Error(getNewsErrorMessage(error));
  }
}

/** Récupère les commentaires d'un post. */
export async function getPostComments(
  postId: string,
  limit = 50,
  after?: string
): Promise<PostComment[]> {
  const { data, error } = await supabase.rpc('get_post_comments', {
    p_post_id: postId,
    p_limit: limit,
    p_after: after ?? null,
  });

  if (error) {
    throw new Error(getNewsErrorMessage(error));
  }

  return ((data ?? []) as unknown[]).map(mapPostComment);
}

/** Signale un post. */
export async function reportPost(
  postId: string,
  reason: string
): Promise<void> {
  const { error } = await supabase.rpc('report_post', {
    p_post_id: postId,
    p_reason: reason,
  });

  if (error) {
    throw new Error(getNewsErrorMessage(error));
  }
}

function getServerErrorCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }

  if (typeof error === 'string') return error;

  return '';
}

/** Signale un commentaire. */
export async function reportComment(
  commentId: string,
  reason: string
): Promise<void> {
  const { error } = await supabase.rpc('report_comment', {
    p_comment_id: commentId,
    p_reason: reason,
  });

  if (error) {
    const rawCode = getServerErrorCode(error);

    if (rawCode.includes('forbidden')) {
      throw new NewsError(
        'forbidden_own_comment',
        getNewsErrorMessage('forbidden_own_comment')
      );
    }

    if (rawCode.includes('rate_limited')) {
      throw new NewsError(
        'rate_limited_report',
        getNewsErrorMessage('rate_limited_report')
      );
    }

    const message = getNewsErrorMessage(error);
    const code = /^[a-z_]+$/.test(rawCode) ? rawCode : 'unknown_error';

    throw new NewsError(code, message);
  }
}
