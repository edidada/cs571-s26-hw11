const CHAT_BASE = 'https://cs571api.cs.wisc.edu/rest/s26/hw11/chat/';

async function chatRequest(path, options = {}) {
    const response = await fetch(CHAT_BASE + path, {
        ...options, credentials: 'include',
        headers: { 'X-CS571-ID': globalThis.CS571.getBadgerId(), ...(options.body ? { 'Content-Type': 'application/json' } : {}) }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.msg || 'Chat request failed.');
    return data;
}

export async function getToolDefs() {
    const rooms = await chatRequest('chatrooms');
    if (!Array.isArray(rooms) || rooms.some(room => typeof room !== 'string')) throw new Error('Invalid chatroom list.');
    const roomSchema = { type: 'string', enum: rooms };
    const define = (name, description, properties = {}, required = []) => ({
        type: 'function', name, description,
        parameters: { type: 'object', properties, required, additionalProperties: false }
    });
    return [
        define('login', 'Tell the user to click the Login button. Never collect credentials in chat.'),
        define('register', 'Tell the user to click the Register button. Never collect credentials in chat.'),
        define('logout', 'Tell the user to click the Logout button.'),
        define('whoami', 'Check the current login status.'),
        define('get_chatrooms', 'Get all available chatroom names.'),
        define('get_messages', 'Get up to ten latest messages, optionally filtered to a chatroom.', {
            chatroom: roomSchema, n: { type: 'integer', minimum: 1, maximum: 10 }
        }),
        define('create_post', 'Propose a post and ask the user to confirm it in the confirmation modal before posting.', {
            chatroom: roomSchema, title: { type: 'string' }, content: { type: 'string' }
        }, ['chatroom', 'title', 'content'])
    ];
}

export async function executeTool(call, { tools, confirmPost }) {
    const definition = tools.find(tool => tool.name === call.name);
    if (!definition) throw new Error('Unknown tool: ' + call.name);
    const args = call.arguments || {};
    if (typeof args !== 'object' || Array.isArray(args)) throw new Error('Tool arguments must be an object.');
    const controls = { login: 'Login', register: 'Register', logout: 'Logout' };
    if (Object.hasOwn(controls, call.name)) return `Please click the ${controls[call.name]} button in the navbar. Do not enter credentials in chat.`;
    if (call.name === 'whoami') return JSON.stringify(await chatRequest('whoami'));
    if (call.name === 'get_chatrooms') return JSON.stringify(await chatRequest('chatrooms'));
    if (args.chatroom !== undefined && !definition.parameters.properties.chatroom.enum.includes(args.chatroom)) throw new Error('Unknown chatroom.');
    if (call.name === 'get_messages') {
        if (args.n !== undefined && (!Number.isInteger(args.n) || args.n < 1)) throw new Error('n must be a positive integer.');
        const data = await chatRequest('messages' + (args.chatroom === undefined ? '' : '?chatroom=' + encodeURIComponent(args.chatroom)));
        return JSON.stringify({ ...data, messages: data.messages.slice(0, Math.min(args.n ?? 10, 10)) });
    }
    if (call.name === 'create_post') {
        if (typeof args.chatroom !== 'string' || typeof args.title !== 'string' || !args.title.trim() || typeof args.content !== 'string' || !args.content.trim()) throw new Error('A chatroom, title and content are required.');
        const user = await chatRequest('whoami');
        if (!user.isLoggedIn) return 'Please click Login or Register before creating a post.';
        const post = { chatroom: args.chatroom, title: args.title, content: args.content };
        if (!await confirmPost(post)) return 'The user cancelled the post. Nothing was posted.';
        return JSON.stringify(await chatRequest('messages?chatroom=' + encodeURIComponent(post.chatroom), {
            method: 'POST', body: JSON.stringify({ title: post.title, content: post.content })
        }));
    }
    throw new Error('Unsupported tool.');
}
