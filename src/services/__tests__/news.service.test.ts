import type { PreparedImage } from '@/services/media.service';
import {
  addComment,
  createPost,
  deleteComment,
  deletePost,
  getFeed,
  getNewsErrorMessage,
  getPostComments,
  getPostImageUrl,
  NewsError,
  reportComment,
  reportPost,
  toggleReaction,
} from '@/services/news.service';
import { base64ToArrayBuffer } from '@/utils/base64';

const mockRpc = jest.fn();
const mockUpload = jest.fn();
const mockRemove = jest.fn();
const mockGetPublicUrl = jest.fn();
const mockStorageFrom = jest.fn();

jest.mock('@/utils/id', () => ({
  generateId: jest.fn().mockReturnValue('generated-uuid'),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    storage: {
      from: (...args: unknown[]) => mockStorageFrom(...args),
    },
    auth: {
      getSession: jest.fn().mockResolvedValue({
        data: { session: { user: { id: 'user-1' } } },
        error: null,
      }),
    },
  },
}));

const preparedImage: PreparedImage = {
  uri: 'file:///test.jpg',
  base64: 'aGVsbG8=',
  width: 100,
  height: 100,
};

const rawPost = {
  id: 'post-1',
  author_id: 'user-a',
  author_username: 'alice',
  author_display_name: 'Alice',
  author_avatar_url: 'https://avatar/alice',
  content: 'Hello',
  image_path: 'user-a/uuid.jpg',
  image_url: null,
  visibility: 'public',
  created_at: '2024-01-01T00:00:00Z',
  reaction_count: '5',
  comment_count: '2',
  reacted_by_me: false,
};

const expectedPost = {
  id: 'post-1',
  authorId: 'user-a',
  authorUsername: 'alice',
  authorDisplayName: 'Alice',
  authorAvatarUrl: 'https://avatar/alice',
  content: 'Hello',
  imagePath: 'user-a/uuid.jpg',
  imageUrl: 'https://public.url/post-image.jpg',
  visibility: 'public',
  createdAt: '2024-01-01T00:00:00Z',
  reactionCount: 5,
  commentCount: 2,
  reactedByMe: false,
} as const;

const rawComment = {
  id: 'comment-1',
  post_id: 'post-1',
  author_id: 'user-b',
  author_username: 'bob',
  author_display_name: null,
  author_avatar_url: null,
  content: 'Super !',
  created_at: '2024-01-01T01:00:00Z',
  parent_id: null,
  is_deleted: false,
};

const expectedComment = {
  id: 'comment-1',
  postId: 'post-1',
  authorId: 'user-b',
  authorUsername: 'bob',
  authorDisplayName: null,
  authorAvatarUrl: null,
  content: 'Super !',
  createdAt: '2024-01-01T01:00:00Z',
  parentId: null,
  isDeleted: false,
};

describe('news.service', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockUpload.mockReset().mockResolvedValue({ error: null });
    mockRemove.mockReset().mockResolvedValue({ error: null });
    mockGetPublicUrl.mockReset().mockReturnValue({
      data: { publicUrl: 'https://public.url/post-image.jpg' },
    });
    mockStorageFrom.mockReset().mockReturnValue({
      upload: mockUpload,
      remove: mockRemove,
      getPublicUrl: mockGetPublicUrl,
    });
  });

  describe('getFeed', () => {
    it('retourne une liste de posts convertis en camelCase', async () => {
      mockRpc.mockResolvedValue({ data: [rawPost], error: null });

      const result = await getFeed();

      expect(mockRpc).toHaveBeenCalledTimes(1);
      expect(mockRpc).toHaveBeenCalledWith('get_feed', {
        p_limit: 20,
        p_before: null,
      });
      expect(result).toEqual([expectedPost]);
    });

    it('passe les paramètres limit et before', async () => {
      mockRpc.mockResolvedValue({ data: [], error: null });

      await getFeed(10, 'post-cursor');

      expect(mockRpc).toHaveBeenCalledWith('get_feed', {
        p_limit: 10,
        p_before: 'post-cursor',
      });
    });

    it('traduit une erreur serveur', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'post_not_found' },
      });

      await expect(getFeed()).rejects.toThrow('Post not found.');
    });
  });

  describe('createPost', () => {
    it('envoie une image puis appelle la RPC et retourne l identifiant', async () => {
      mockRpc.mockResolvedValue({
        data: 'post-new',
        error: null,
      });

      const result = await createPost({ content: 'Mon post', image: preparedImage });

      expect(mockStorageFrom).toHaveBeenCalledWith('post-images');
      expect(mockUpload).toHaveBeenCalledTimes(1);
      expect(mockUpload).toHaveBeenCalledWith(
        'user-1/generated-uuid.jpg',
        base64ToArrayBuffer(preparedImage.base64),
        {
          contentType: 'image/jpeg',
          upsert: false,
        }
      );
      expect(mockRpc).toHaveBeenCalledTimes(1);
      expect(mockRpc).toHaveBeenCalledWith('create_post', {
        p_content: 'Mon post',
        p_image_path: 'user-1/generated-uuid.jpg',
        p_visibility: 'public',
      });
      expect(result).toBe('post-new');
    });

    it('appelle la RPC sans image et retourne l identifiant', async () => {
      mockRpc.mockResolvedValue({ data: 'post-text', error: null });

      const result = await createPost({ content: 'Texte seul' });

      expect(mockUpload).not.toHaveBeenCalled();
      expect(mockRpc).toHaveBeenCalledWith('create_post', {
        p_content: 'Texte seul',
        p_image_path: null,
        p_visibility: 'public',
      });
      expect(result).toBe('post-text');
    });

    it('transmet une visibilité restreinte à friends', async () => {
      mockRpc.mockResolvedValue({ data: 'post-friends', error: null });

      const result = await createPost({ content: 'Friends', visibility: 'friends' });

      expect(mockRpc).toHaveBeenCalledWith('create_post', {
        p_content: 'Friends',
        p_image_path: null,
        p_visibility: 'friends',
      });
      expect(result).toBe('post-friends');
    });

    it('supprime le fichier envoyé si la RPC échoue', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'rate_limited' },
      });

      await expect(
        createPost({ content: 'Trop', image: preparedImage })
      ).rejects.toThrow('You have posted too many times. Try again in a moment.');

      expect(mockRpc).toHaveBeenCalledTimes(1);
      expect(mockRemove).toHaveBeenCalledTimes(1);
      expect(mockRemove).toHaveBeenCalledWith(['user-1/generated-uuid.jpg']);
    });

    it('ignore le nettoyage silencieusement si la suppression échoue', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'rate_limited' },
      });
      mockRemove.mockRejectedValue(new Error('network'));

      await expect(
        createPost({ content: 'Trop', image: preparedImage })
      ).rejects.toThrow('You have posted too many times. Try again in a moment.');

      expect(mockRemove).toHaveBeenCalledTimes(1);
    });

    it('ne appelle pas la RPC si la mise en ligne de l image échoue', async () => {
      mockUpload.mockResolvedValue({ error: { message: 'storage_error' } });

      await expect(
        createPost({ content: 'Avec image', image: preparedImage })
      ).rejects.toThrow('Unable to publish the photo.');

      expect(mockRpc).not.toHaveBeenCalled();
      expect(mockRemove).not.toHaveBeenCalled();
    });

    it('nettoie l image si la RPC ne renvoie aucune donnée', async () => {
      mockRpc.mockResolvedValue({ data: null, error: null });

      await expect(
        createPost({ content: 'Échec silencieux', image: preparedImage })
      ).rejects.toThrow('An error occurred. Try again.');

      expect(mockRpc).toHaveBeenCalledTimes(1);
      expect(mockRemove).toHaveBeenCalledTimes(1);
      expect(mockRemove).toHaveBeenCalledWith(['user-1/generated-uuid.jpg']);
    });
  });

  describe('deletePost', () => {
    it('appelle delete_post avec le bon paramètre', async () => {
      mockRpc.mockResolvedValue({ data: null, error: null });

      await deletePost('post-1');

      expect(mockRpc).toHaveBeenCalledWith('delete_post', {
        p_post_id: 'post-1',
      });
    });

    it('traduit une erreur serveur', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'forbidden' },
      });

      await expect(deletePost('post-1')).rejects.toThrow(
        "You do not have permission to do that."
      );
    });
  });

  describe('toggleReaction', () => {
    it('appelle toggle_reaction et retourne un booléen', async () => {
      mockRpc.mockResolvedValue({ data: true, error: null });

      const result = await toggleReaction('post-1');

      expect(mockRpc).toHaveBeenCalledWith('toggle_reaction', {
        p_post_id: 'post-1',
      });
      expect(result).toBe(true);
    });

    it('convertit la réponse en booléen', async () => {
      mockRpc.mockResolvedValue({ data: 0, error: null });

      const result = await toggleReaction('post-1');

      expect(result).toBe(false);
    });

    it('traduit une erreur serveur', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'post_not_found' },
      });

      await expect(toggleReaction('post-1')).rejects.toThrow(
        'Post not found.'
      );
    });
  });

  describe('addComment', () => {
    it('appelle add_comment et retourne un id', async () => {
      mockRpc.mockResolvedValue({ data: 'comment-new', error: null });

      const result = await addComment('post-1', 'Génial !');

      expect(mockRpc).toHaveBeenCalledWith('add_comment', {
        p_post_id: 'post-1',
        p_content: 'Génial !',
        p_parent_id: null,
      });
      expect(result).toBe('comment-new');
    });

    it('envoie un parentId quand il est fourni', async () => {
      mockRpc.mockResolvedValue({ data: 'comment-reply', error: null });

      const result = await addComment('post-1', 'Génial !', 'parent-1');

      expect(mockRpc).toHaveBeenCalledWith('add_comment', {
        p_post_id: 'post-1',
        p_content: 'Génial !',
        p_parent_id: 'parent-1',
      });
      expect(result).toBe('comment-reply');
    });

    it('traduit une erreur serveur', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'invalid_content' },
      });

      await expect(addComment('post-1', 'x')).rejects.toThrow('Invalid content.');
    });

    it('lance un message dédié pour rate_limited', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'rate_limited' },
      });

      await expect(addComment('post-1', 'x')).rejects.toThrow(
        'You have commented too many times. Try again in a moment.'
      );
    });
  });

  describe('deleteComment', () => {
    it('appelle delete_comment avec le bon paramètre', async () => {
      mockRpc.mockResolvedValue({ data: null, error: null });

      await deleteComment('comment-1');

      expect(mockRpc).toHaveBeenCalledWith('delete_comment', {
        p_comment_id: 'comment-1',
      });
    });

    it('traduit une erreur serveur', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'forbidden' },
      });

      await expect(deleteComment('comment-1')).rejects.toThrow(
        "You do not have permission to do that."
      );
    });
  });

  describe('getPostComments', () => {
    it('retourne les commentaires convertis en camelCase', async () => {
      mockRpc.mockResolvedValue({ data: [rawComment], error: null });

      const result = await getPostComments('post-1');

      expect(mockRpc).toHaveBeenCalledWith('get_post_comments', {
        p_post_id: 'post-1',
        p_limit: 50,
        p_after: null,
      });
      expect(result).toEqual([expectedComment]);
    });

    it('passe les paramètres limit et after', async () => {
      mockRpc.mockResolvedValue({ data: [], error: null });

      await getPostComments('post-1', 10, 'comment-cursor');

      expect(mockRpc).toHaveBeenCalledWith('get_post_comments', {
        p_post_id: 'post-1',
        p_limit: 10,
        p_after: 'comment-cursor',
      });
    });

    it('mappe parentId et isDeleted', async () => {
      mockRpc.mockResolvedValue({
        data: [
          {
            ...rawComment,
            parent_id: 'parent-1',
            is_deleted: true,
          },
        ],
        error: null,
      });

      const result = await getPostComments('post-1');

      expect(result[0]).toMatchObject({
        parentId: 'parent-1',
        isDeleted: true,
      });
    });

    it('traduit une erreur serveur', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'post_not_found' },
      });

      await expect(getPostComments('post-1')).rejects.toThrow(
        'Post not found.'
      );
    });
  });

  describe('reportPost', () => {
    it('appelle report_post avec les bons paramètres', async () => {
      mockRpc.mockResolvedValue({ data: null, error: null });

      await reportPost('post-1', 'Inappropriate content');

      expect(mockRpc).toHaveBeenCalledWith('report_post', {
        p_post_id: 'post-1',
        p_reason: 'Inappropriate content',
      });
    });

    it('traduit une erreur serveur', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'invalid_reason' },
      });

      await expect(reportPost('post-1', '')).rejects.toThrow(
        'Invalid report reason.'
      );
    });
  });

  describe('reportComment', () => {
    it('appelle report_comment avec les bons paramètres', async () => {
      mockRpc.mockResolvedValue({ data: null, error: null });

      await reportComment('comment-1', 'inappropriate');

      expect(mockRpc).toHaveBeenCalledWith('report_comment', {
        p_comment_id: 'comment-1',
        p_reason: 'inappropriate',
      });
    });

    it('lance NewsError forbidden_own_comment pour un commentaire personnel', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'forbidden' },
      });

      let thrown: unknown;
      try {
        await reportComment('comment-1', 'inappropriate');
      } catch (e) {
        thrown = e;
      }

      expect(thrown).toBeInstanceOf(NewsError);
      expect((thrown as NewsError).code).toBe('forbidden_own_comment');
      expect((thrown as NewsError).message).toBe(
        "You can't report your own comment."
      );
      expect((thrown as NewsError).message).not.toContain('forbidden');
    });

    it('lance NewsError comment_not_found avec le code exact', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'comment_not_found' },
      });

      let thrown: unknown;
      try {
        await reportComment('comment-1', 'inappropriate');
      } catch (e) {
        thrown = e;
      }

      expect(thrown).toBeInstanceOf(NewsError);
      expect((thrown as NewsError).code).toBe('comment_not_found');
      expect((thrown as NewsError).message).toBe(
        'This comment is no longer available.'
      );
      expect((thrown as NewsError).message).not.toContain('comment_not_found');
    });

    it('traduit invalid_reason', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'invalid_reason' },
      });

      await expect(reportComment('comment-1', '')).rejects.toThrow(
        'Invalid report reason.'
      );
    });

    it('lance NewsError rate_limited_report pour les signalements', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'rate_limited' },
      });

      let thrown: unknown;
      try {
        await reportComment('comment-1', 'inappropriate');
      } catch (e) {
        thrown = e;
      }

      expect(thrown).toBeInstanceOf(NewsError);
      expect((thrown as NewsError).code).toBe('rate_limited_report');
      expect((thrown as NewsError).message).toBe(
        'You have reported too many times. Try again later.'
      );
      expect((thrown as NewsError).message).not.toContain(
        'posted too many times'
      );
    });

    it('traduit not_authenticated', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'not_authenticated' },
      });

      await expect(reportComment('comment-1', 'inappropriate')).rejects.toThrow(
        'Sign in to post or interact.'
      );
    });

    it('renvoie un message générique pour une erreur réseau', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'Network request failed' },
      });

      let thrown: unknown;
      try {
        await reportComment('comment-1', 'inappropriate');
      } catch (e) {
        thrown = e;
      }

      expect(thrown).toBeInstanceOf(NewsError);
      expect((thrown as NewsError).code).toBe('unknown_error');
      expect((thrown as NewsError).message).toBe('An error occurred. Try again.');
    });
  });

  describe('getPostImageUrl', () => {
    it('retourne null pour un chemin vide', () => {
      expect(getPostImageUrl('')).toBeNull();
      expect(getPostImageUrl(null as unknown as string)).toBeNull();
      expect(mockStorageFrom).not.toHaveBeenCalled();
    });

    it('retourne une URL publique via le bucket post-images', () => {
      const url = getPostImageUrl('user-1/uuid.jpg');

      expect(mockStorageFrom).toHaveBeenCalledWith('post-images');
      expect(mockGetPublicUrl).toHaveBeenCalledWith('user-1/uuid.jpg');
      expect(url).toBe('https://public.url/post-image.jpg');
    });
  });

  describe('getNewsErrorMessage', () => {
    it.each([
      ['not_authenticated', 'Sign in to post or interact.'],
      ['empty_post', 'The post cannot be empty.'],
      ['content_too_long', 'The content is too long.'],
      ['invalid_visibility', 'Invalid visibility.'],
      ['invalid_image_path', 'Invalid image.'],
      ['post_not_found', 'Post not found.'],
      ['comment_not_found', 'This comment is no longer available.'],
      ['forbidden', "You do not have permission to do that."],
      ['forbidden_own_comment', "You can't report your own comment."],
      ['invalid_content', 'Invalid content.'],
      ['invalid_reason', 'Invalid report reason.'],
      [
        'rate_limited',
        'You have posted too many times. Try again in a moment.',
      ],
      [
        'rate_limited_report',
        'You have reported too many times. Try again later.',
      ],
    ])(
      'traduit le code %s en message français',
      (code, expected) => {
        expect(getNewsErrorMessage(new Error(code))).toBe(expected);
        expect(getNewsErrorMessage(code)).toBe(expected);
      }
    );

    it('retourne un message générique pour les erreurs inconnues', () => {
      expect(getNewsErrorMessage(new Error('unknown_failure'))).toBe(
        'An error occurred. Try again.'
      );
    });

    it('retourne un message générique pour une valeur non erreur', () => {
      expect(getNewsErrorMessage(null)).toBe('An error occurred. Try again.');
    });
  });
});
