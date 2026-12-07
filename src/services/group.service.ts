import { supabase } from '@/lib/supabase';
import { base64ToArrayBuffer } from '@/utils/base64';
import { MediaError } from '@/services/media.service';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export type GroupMember = {
  user_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  role: 'admin' | 'member';
  joined_at: string;
};

export type CreateGroupResult = {
  conversationId: string;
};

export async function createGroup(
  name: string,
  memberIds: string[]
): Promise<CreateGroupResult> {
  const trimmedName = name.trim();

  if (trimmedName.length < 2) {
    throw new Error('Le nom du groupe doit contenir au moins 2 caractères.');
  }

  if (memberIds.length === 0) {
    throw new Error('Sélectionne au moins un membre.');
  }

  const { data, error } = await supabase.rpc('create_group', {
    p_name: trimmedName,
    p_member_ids: memberIds,
  });

  if (error) throw new Error(error.message);
  if (!data) throw new Error('Impossible de créer le groupe.');

  return {
    conversationId: data as string,
  };
}

export async function getGroupMembers(
  conversationId: string
): Promise<GroupMember[]> {
  const { data, error } = await supabase.rpc('get_group_members', {
    p_conversation_id: conversationId,
  });


  if (error) throw new Error(error.message);


  return ((data ?? []) as GroupMember[]).map((member) => ({
    ...member,
    role: member.role === 'admin' ? 'admin' : 'member',
  }));
}


export async function addGroupMembers(
  conversationId: string,
  userIds: string[]
): Promise<void> {
  if (userIds.length === 0) {
    throw new Error('Sélectionne au moins un membre.');
  }

  const { error } = await supabase.rpc('add_group_members', {
    p_conversation_id: conversationId,
    p_user_ids: userIds,
  });


  if (error) throw new Error(error.message);
}

export async function removeGroupMember(
  conversationId: string,
  userId: string
): Promise<void> {
  const { error } = await supabase.rpc('remove_group_member', {
    p_conversation_id: conversationId,
    p_user_id: userId,
  });

  if (error) throw new Error(error.message);
}

export async function leaveGroup(conversationId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_group', {
    p_conversation_id: conversationId,
  });

  if (error) throw new Error(error.message);
}

export async function updateGroup(
  conversationId: string,
  name: string,
  avatarUrl: string | null
): Promise<void> {
  const trimmedName = name.trim();

  if (trimmedName.length < 2) {
    throw new Error('Le nom du groupe doit contenir au moins 2 caractères.');
  }

  const { error } = await supabase.rpc('update_group', {
    p_conversation_id: conversationId,
    p_name: trimmedName,
    p_avatar_url: avatarUrl,
  });

  if (error) throw new Error(error.message);
}

/** Promouvoir un membre en administrateur. */
export async function promoteToAdmin(
  conversationId: string,
  userId: string
): Promise<void> {
  const { error } = await supabase.rpc('promote_to_admin', {
    p_conversation_id: conversationId,
    p_user_id: userId,
  });

  if (error) throw new Error(error.message);
}

/** Rétrograder un administrateur en membre simple. */
export async function demoteFromAdmin(
  conversationId: string,
  userId: string
): Promise<void> {
  const { error } = await supabase.rpc('demote_from_admin', {
    p_conversation_id: conversationId,
    p_user_id: userId,
  });

  if (error) throw new Error(error.message);
}

export type AvailableUser = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
};


/** Retourne les utilisateurs qui ne sont pas encore membres du groupe. */
export async function getAvailableUsersToAdd(
  conversationId: string,
  search: string = ''
): Promise<AvailableUser[]> {
  const term = search.trim();

  const members = await getGroupMembers(conversationId);
  const memberIds = new Set(
    members.map((member) => member.user_id)
  );

  let query = supabase
    .from('profiles')
    .select('id, username, display_name, avatar_url')
    .order('username', { ascending: true })
    .limit(50);

  if (term.length > 0) {
    query = query.or(
      `username.ilike.%${term}%,display_name.ilike.%${term}%`
    );
  }

  const { data, error } = await query;

  if (error) throw new Error(error.message);

  const users = ((data ?? []) as AvailableUser[]).filter(
    (user) => !!user.id && !memberIds.has(user.id)
  );

  return users;
}


export const GROUP_AVATARS_BUCKET = 'group-avatars';

const GROUP_AVATAR_SIZE = 512;
const GROUP_AVATAR_QUALITY = 0.8;
const GROUP_AVATAR_MAX_BYTES = 2 * 1024 * 1024;

export type PreparedGroupAvatar = {
  uri: string;
  base64: string;
};

/** Recadre en carré (centre), réduit à 512 px et compresse en JPEG. */
async function prepareGroupAvatar(
  asset: ImagePicker.ImagePickerAsset
): Promise<PreparedGroupAvatar> {
  let result: { uri: string; base64?: string };

  try {
    const side = Math.min(asset.width, asset.height);
    const context = ImageManipulator.manipulate(asset.uri);

    context.crop({
      originX: Math.floor((asset.width - side) / 2),
      originY: Math.floor((asset.height - side) / 2),
      width: side,
      height: side,
    });

    if (side > GROUP_AVATAR_SIZE) {
      context.resize({ width: GROUP_AVATAR_SIZE });
    }

    const rendered = await context.renderAsync();

    result = await rendered.saveAsync({
      format: SaveFormat.JPEG,
      compress: GROUP_AVATAR_QUALITY,
      base64: true,
    });
  } catch {
    throw new MediaError('Impossible de préparer la photo.');
  }

  if (!result.base64) {
    throw new MediaError('Impossible de préparer la photo.');
  }

  if (Math.floor((result.base64.length * 3) / 4) > GROUP_AVATAR_MAX_BYTES) {
    throw new MediaError('Photo trop volumineuse (2 Mo maximum).');
  }

  return { uri: result.uri, base64: result.base64 };
}

/** Choisit une photo (galerie ou caméra). Retourne null si l'utilisateur annule. */
export async function pickGroupAvatar(
  source: 'library' | 'camera'
): Promise<PreparedGroupAvatar | null> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();

    if (!permission.granted) {
      throw new MediaError(
        "Autorise l'accès à la caméra dans les réglages de ton téléphone."
      );
    }
  }

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  };

  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);

  if (result.canceled || !result.assets[0]) return null;

  return prepareGroupAvatar(result.assets[0]);
}

/** Envoie l'avatar dans Storage et met à jour la conversation. */
export async function uploadGroupAvatar(
  conversationId: string,
  imageBase64: string
): Promise<string> {
  const estimatedBytes = Math.floor((imageBase64.length * 3) / 4);

  if (estimatedBytes > GROUP_AVATAR_MAX_BYTES) {
    throw new MediaError('Photo trop volumineuse (2 Mo maximum).');
  }

  const path = `${conversationId}.jpg`;

  const { error: uploadError } = await supabase.storage
    .from(GROUP_AVATARS_BUCKET)
    .upload(path, base64ToArrayBuffer(imageBase64), {
      contentType: 'image/jpeg',
      upsert: true,
    });

  if (uploadError) {
    throw new MediaError("Impossible d'envoyer la photo. Réessaie.");
  }

  const url = supabase.storage
    .from(GROUP_AVATARS_BUCKET)
    .getPublicUrl(path).data.publicUrl;

  const { error: updateError } = await supabase
    .from('conversations')
    .update({ avatar_url: url })
    .eq('id', conversationId)
    .eq('type', 'group');

  if (updateError) {
    throw new MediaError("Impossible d'enregistrer la photo. Réessaie.");
  }

  return url;
}