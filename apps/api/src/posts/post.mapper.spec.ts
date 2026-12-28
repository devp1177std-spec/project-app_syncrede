import { mapCommentToDto, mapPostToDto } from './post.mapper';

describe('post.mapper username fallbacks', () => {
  const now = new Date('2026-01-01T00:00:00.000Z');

  it('uses the real username when present on posts and comments', () => {
    const postDto = mapPostToDto(
      {
        id: 'post-1',
        authorId: 'user_abc123def456',
        author: {
          id: 'user_abc123def456',
          username: 'realhandle',
          displayUsername: null,
          name: 'Real Name',
          image: null,
          isVerified: false,
          location: null,
          isPrivate: false,
        },
        caption: 'Hello',
        media: [],
        likesCount: 0,
        commentsCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      { isFollowing: false, likedByMe: false, savedByMe: false },
    );

    expect(postDto.author.username).toBe('realhandle');
    expect(postDto.author.displayName).toBe('Real Name');

    const commentDto = mapCommentToDto({
      id: 'comment-1',
      postId: 'post-1',
      parentId: null,
      userId: 'user_xyz789ghi012',
      user: {
        id: 'user_xyz789ghi012',
        username: 'commenter',
        displayUsername: null,
        name: 'Commenter Name',
        image: null,
        isVerified: false,
      },
      text: 'Nice!',
      createdAt: now,
      updatedAt: now,
    });

    expect(commentDto.author.username).toBe('commenter');
    expect(commentDto.author.displayName).toBe('Commenter Name');
  });

  it('falls back to the full user ID instead of a fabricated user_<6chars> handle when username is null', () => {
    const fullAuthorId = 'Lzjeoz9876543210abcdef';
    const postDto = mapPostToDto(
      {
        id: 'post-2',
        authorId: fullAuthorId,
        author: {
          id: fullAuthorId,
          username: null,
          displayUsername: null,
          name: 'No Handle User',
          image: null,
          isVerified: false,
          location: null,
          isPrivate: false,
        },
        caption: 'World',
        media: [],
        likesCount: 0,
        commentsCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      { isFollowing: false, likedByMe: false, savedByMe: false },
    );

    expect(postDto.author.username).toBe(fullAuthorId);
    expect(postDto.author.username).not.toMatch(/^user_[A-Za-z0-9]{6}$/);
    expect(postDto.author.displayName).toBe('No Handle User');

    const fullCommenterId = 'CmntId1234567890abcdef';
    const commentDto = mapCommentToDto({
      id: 'comment-2',
      postId: 'post-2',
      parentId: null,
      userId: fullCommenterId,
      user: {
        id: fullCommenterId,
        username: null,
        displayUsername: null,
        name: null,
        image: null,
        isVerified: false,
      },
      text: 'Hi!',
      createdAt: now,
      updatedAt: now,
    });

    expect(commentDto.author.username).toBe(fullCommenterId);
    expect(commentDto.author.username).not.toMatch(/^user_[A-Za-z0-9]{6}$/);
    expect(commentDto.author.displayName).toBe('User');
  });
});
