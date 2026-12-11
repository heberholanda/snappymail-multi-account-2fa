(rl => {
	// The server enforces the rule; this only asks for the code at the right moment.
	const NS = 'PLUGIN_LINKED_2FA/',
		t = key => rl.i18n(NS + key),

		request = (action, params) => new Promise(resolve =>
			rl.pluginRemoteRequest((iError, data) => resolve({
				result: iError ? null : data?.Result,
				reason: (data?.messageAdditional || '').match(/linked-2fa:([a-z-]+)/)?.[1] || ''
			}), action, params)
		);
})(window.rl);
