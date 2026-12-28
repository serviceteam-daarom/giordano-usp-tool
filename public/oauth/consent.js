// Works from /oauth/consent and from /oauth/consent/.
const id = new URLSearchParams(location.search).get('authorization_id') || '';
const root = location.pathname.replace(/\/oauth\/consent(\.html|\/)?$/, '/');
location.replace(root + (id ? '?authorization_id=' + encodeURIComponent(id) : ''));
