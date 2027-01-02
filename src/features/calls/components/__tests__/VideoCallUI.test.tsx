jest.mock('@livekit/react-native', () => ({
  VideoView: 'VideoView',
}));

import { LocalVideoTrack, RemoteVideoTrack, Track } from 'livekit-client';
import { getLocalVideoTrack } from '@/features/calls/components/VideoCallUI';
import type { Room } from 'livekit-client';

describe('VideoCallUI helpers', () => {
  function makeRoom(publication: { track: unknown } | undefined): Room {
    return {
      localParticipant: {
        getTrackPublication: jest.fn().mockReturnValue(publication),
      },
    } as unknown as Room;
  }

  it('returns the local video track', () => {
    const localTrack = Object.assign(new (LocalVideoTrack as any)(), {
      source: Track.Source.Camera,
    });

    const room = makeRoom({ track: localTrack });

    expect(getLocalVideoTrack(room)).toBe(localTrack);
  });

  it('ignores a remote video track on the local publication', () => {
    const remoteTrack = Object.assign(new (RemoteVideoTrack as any)(), {
      source: Track.Source.Camera,
    });

    const room = makeRoom({ track: remoteTrack });

    expect(getLocalVideoTrack(room)).toBeUndefined();
  });

  it('returns undefined when the camera publication is missing', () => {
    const room = makeRoom(undefined);

    expect(getLocalVideoTrack(room)).toBeUndefined();
  });
});
