export interface EmojiEntry {
  emoji: string;
  name: string;
  keywords: string[];
  category: EmojiCategoryId;
}

export type EmojiCategoryId =
  | 'smileys'
  | 'gestures'
  | 'hearts'
  | 'celebration'
  | 'objects'
  | 'symbols';

export interface EmojiCategory {
  id: EmojiCategoryId;
  label: string;
  icon: string;
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  { id: 'smileys', label: 'Smileys', icon: '😀' },
  { id: 'gestures', label: 'Hands', icon: '👋' },
  { id: 'hearts', label: 'Hearts', icon: '❤️' },
  { id: 'celebration', label: 'Party', icon: '🎉' },
  { id: 'objects', label: 'Objects', icon: '📎' },
  { id: 'symbols', label: 'Symbols', icon: '✅' },
];

export const EMOJI_CATALOG: EmojiEntry[] = [
  // Smileys
  { emoji: '😀', name: 'grinning face', keywords: ['happy', 'smile', 'joy'], category: 'smileys' },
  { emoji: '😃', name: 'grinning face with big eyes', keywords: ['happy', 'smile'], category: 'smileys' },
  { emoji: '😄', name: 'grinning face with smiling eyes', keywords: ['happy', 'laugh'], category: 'smileys' },
  { emoji: '😁', name: 'beaming face', keywords: ['grin', 'happy'], category: 'smileys' },
  { emoji: '😂', name: 'face with tears of joy', keywords: ['laugh', 'lol', 'funny'], category: 'smileys' },
  { emoji: '🤣', name: 'rolling on the floor laughing', keywords: ['rofl', 'lol', 'funny'], category: 'smileys' },
  { emoji: '😊', name: 'smiling face with smiling eyes', keywords: ['blush', 'warm'], category: 'smileys' },
  { emoji: '😍', name: 'heart eyes', keywords: ['love', 'crush', 'adore'], category: 'smileys' },
  { emoji: '🥰', name: 'smiling face with hearts', keywords: ['love', 'cute'], category: 'smileys' },
  { emoji: '😘', name: 'face blowing a kiss', keywords: ['kiss', 'love'], category: 'smileys' },
  { emoji: '😎', name: 'smiling face with sunglasses', keywords: ['cool', 'chill'], category: 'smileys' },
  { emoji: '🤩', name: 'star struck', keywords: ['wow', 'amazed'], category: 'smileys' },
  { emoji: '🥳', name: 'partying face', keywords: ['party', 'celebrate', 'birthday'], category: 'smileys' },
  { emoji: '🤔', name: 'thinking face', keywords: ['think', 'hmm', 'wonder'], category: 'smileys' },
  { emoji: '😅', name: 'grinning face with sweat', keywords: ['nervous', 'relief', 'phew'], category: 'smileys' },
  { emoji: '😉', name: 'winking face', keywords: ['wink', 'flirt'], category: 'smileys' },
  { emoji: '😇', name: 'smiling face with halo', keywords: ['angel', 'innocent'], category: 'smileys' },
  { emoji: '🤗', name: 'hugging face', keywords: ['hug', 'warm'], category: 'smileys' },
  { emoji: '😴', name: 'sleeping face', keywords: ['sleep', 'tired', 'zzz'], category: 'smileys' },
  { emoji: '😮', name: 'face with open mouth', keywords: ['wow', 'surprised'], category: 'smileys' },
  { emoji: '😢', name: 'crying face', keywords: ['sad', 'tear'], category: 'smileys' },
  { emoji: '😭', name: 'loudly crying face', keywords: ['sad', 'sob'], category: 'smileys' },
  { emoji: '😡', name: 'pouting face', keywords: ['angry', 'mad'], category: 'smileys' },
  { emoji: '🤯', name: 'exploding head', keywords: ['mind blown', 'shock'], category: 'smileys' },
  { emoji: '🙄', name: 'face with rolling eyes', keywords: ['meh', 'eyeroll'], category: 'smileys' },
  { emoji: '🥺', name: 'pleading face', keywords: ['please', 'puppy'], category: 'smileys' },
  { emoji: '😬', name: 'grimacing face', keywords: ['awkward', 'oops'], category: 'smileys' },
  { emoji: '🤝', name: 'handshake', keywords: ['deal', 'agree', 'team'], category: 'smileys' },

  // Gestures
  { emoji: '👋', name: 'waving hand', keywords: ['hi', 'hello', 'bye'], category: 'gestures' },
  { emoji: '👍', name: 'thumbs up', keywords: ['yes', 'ok', 'like', 'good', 'approve'], category: 'gestures' },
  { emoji: '👎', name: 'thumbs down', keywords: ['no', 'dislike', 'bad'], category: 'gestures' },
  { emoji: '👏', name: 'clapping hands', keywords: ['bravo', 'applause', 'congrats'], category: 'gestures' },
  { emoji: '🙌', name: 'raising hands', keywords: ['yay', 'hooray', 'praise'], category: 'gestures' },
  { emoji: '🙏', name: 'folded hands', keywords: ['please', 'thanks', 'pray'], category: 'gestures' },
  { emoji: '✌️', name: 'victory hand', keywords: ['peace', 'two'], category: 'gestures' },
  { emoji: '👌', name: 'ok hand', keywords: ['perfect', 'nice', 'ok'], category: 'gestures' },
  { emoji: '🤞', name: 'crossed fingers', keywords: ['luck', 'hope'], category: 'gestures' },
  { emoji: '💪', name: 'flexed biceps', keywords: ['strong', 'gym', 'power'], category: 'gestures' },
  { emoji: '🫶', name: 'heart hands', keywords: ['love', 'support'], category: 'gestures' },
  { emoji: '👆', name: 'backhand index pointing up', keywords: ['up', 'this'], category: 'gestures' },
  { emoji: '👇', name: 'backhand index pointing down', keywords: ['down', 'below'], category: 'gestures' },
  { emoji: '👀', name: 'eyes', keywords: ['look', 'see', 'watch'], category: 'gestures' },

  // Hearts
  { emoji: '❤️', name: 'red heart', keywords: ['love', 'heart'], category: 'hearts' },
  { emoji: '🧡', name: 'orange heart', keywords: ['love', 'orange'], category: 'hearts' },
  { emoji: '💛', name: 'yellow heart', keywords: ['love', 'yellow'], category: 'hearts' },
  { emoji: '💚', name: 'green heart', keywords: ['love', 'green'], category: 'hearts' },
  { emoji: '💙', name: 'blue heart', keywords: ['love', 'blue'], category: 'hearts' },
  { emoji: '💜', name: 'purple heart', keywords: ['love', 'purple'], category: 'hearts' },
  { emoji: '🖤', name: 'black heart', keywords: ['love', 'dark'], category: 'hearts' },
  { emoji: '🤍', name: 'white heart', keywords: ['love', 'pure'], category: 'hearts' },
  { emoji: '💔', name: 'broken heart', keywords: ['sad', 'breakup'], category: 'hearts' },
  { emoji: '💕', name: 'two hearts', keywords: ['love', 'affection'], category: 'hearts' },
  { emoji: '💖', name: 'sparkling heart', keywords: ['love', 'sparkle'], category: 'hearts' },
  { emoji: '💯', name: 'hundred points', keywords: ['100', 'perfect', 'agree'], category: 'hearts' },

  // Celebration
  { emoji: '🎉', name: 'party popper', keywords: ['party', 'congrats', 'celebrate'], category: 'celebration' },
  { emoji: '🎊', name: 'confetti ball', keywords: ['party', 'celebrate'], category: 'celebration' },
  { emoji: '🔥', name: 'fire', keywords: ['lit', 'hot', 'awesome'], category: 'celebration' },
  { emoji: '✨', name: 'sparkles', keywords: ['shine', 'magic', 'new'], category: 'celebration' },
  { emoji: '🌟', name: 'glowing star', keywords: ['star', 'awesome'], category: 'celebration' },
  { emoji: '🚀', name: 'rocket', keywords: ['launch', 'fast', 'ship'], category: 'celebration' },
  { emoji: '🏆', name: 'trophy', keywords: ['win', 'winner', 'prize'], category: 'celebration' },
  { emoji: '🎂', name: 'birthday cake', keywords: ['birthday', 'cake'], category: 'celebration' },
  { emoji: '🎁', name: 'wrapped gift', keywords: ['present', 'gift'], category: 'celebration' },
  { emoji: '🎶', name: 'musical notes', keywords: ['music', 'song'], category: 'celebration' },
  { emoji: '☀️', name: 'sun', keywords: ['sunny', 'morning', 'warm'], category: 'celebration' },
  { emoji: '🌈', name: 'rainbow', keywords: ['colors', 'hope'], category: 'celebration' },

  // Objects
  { emoji: '📷', name: 'camera', keywords: ['photo', 'picture'], category: 'objects' },
  { emoji: '🎥', name: 'movie camera', keywords: ['video', 'film'], category: 'objects' },
  { emoji: '🎤', name: 'microphone', keywords: ['voice', 'audio', 'sing'], category: 'objects' },
  { emoji: '🎧', name: 'headphone', keywords: ['music', 'listen', 'audio'], category: 'objects' },
  { emoji: '📄', name: 'page facing up', keywords: ['document', 'file', 'pdf'], category: 'objects' },
  { emoji: '📊', name: 'bar chart', keywords: ['poll', 'stats', 'data'], category: 'objects' },
  { emoji: '📎', name: 'paperclip', keywords: ['attach', 'attachment'], category: 'objects' },
  { emoji: '💡', name: 'light bulb', keywords: ['idea', 'tip'], category: 'objects' },
  { emoji: '☕', name: 'hot beverage', keywords: ['coffee', 'tea', 'break'], category: 'objects' },
  { emoji: '🍕', name: 'pizza', keywords: ['food', 'lunch', 'dinner'], category: 'objects' },
  { emoji: '💻', name: 'laptop', keywords: ['work', 'code', 'computer'], category: 'objects' },
  { emoji: '📱', name: 'mobile phone', keywords: ['phone', 'call'], category: 'objects' },

  // Symbols
  { emoji: '✅', name: 'check mark button', keywords: ['done', 'yes', 'ok', 'check'], category: 'symbols' },
  { emoji: '❌', name: 'cross mark', keywords: ['no', 'wrong', 'cancel'], category: 'symbols' },
  { emoji: '⚠️', name: 'warning', keywords: ['alert', 'caution'], category: 'symbols' },
  { emoji: '❓', name: 'red question mark', keywords: ['question', 'help', 'what'], category: 'symbols' },
  { emoji: '❗', name: 'red exclamation mark', keywords: ['important', 'alert'], category: 'symbols' },
  { emoji: '💬', name: 'speech balloon', keywords: ['chat', 'message', 'talk'], category: 'symbols' },
  { emoji: '🔔', name: 'bell', keywords: ['notification', 'alert'], category: 'symbols' },
  { emoji: '⏰', name: 'alarm clock', keywords: ['time', 'reminder'], category: 'symbols' },
  { emoji: '📍', name: 'round pushpin', keywords: ['location', 'pin', 'map'], category: 'symbols' },
  { emoji: '🔗', name: 'link', keywords: ['url', 'share'], category: 'symbols' },
];
