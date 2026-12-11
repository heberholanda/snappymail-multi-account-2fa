((rl) => {
	// The server enforces the rule; this only asks for the code at the right moment.
	const NS = 'PLUGIN_MULTI_ACCOUNT_2FA/',
		t = (key) => rl.i18n(NS + key),
		request = (action, params) =>
			new Promise((resolve) =>
				rl.pluginRemoteRequest(
					(iError, data) =>
						resolve({
							result: iError ? null : data?.Result,
							reason: (data?.messageAdditional || '').match(/linked-2fa:([a-z-]+)/)?.[1] || ''
						}),
					action,
					params
				)
			),
		// Dialog asking for the code of `email`; resolves true once the server accepted it.
		askCode = (email) =>
			new Promise((resolve) => {
				const dialog = document.createElement('dialog');
				dialog.className = 'linked-2fa';
				dialog.style.cssText = 'padding:20px;border:1px solid #8888;border-radius:12px;max-width:340px';
				dialog.innerHTML =
					'<form method="dialog">' +
					'<h3 style="margin-top:0"></h3><p class="who"></p>' +
					'<input name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required' +
					' autocomplete="one-time-code" style="width:100%;box-sizing:border-box">' +
					'<label style="display:block;margin:10px 0"><input name="remember" type="checkbox" checked> <span></span></label>' +
					'<p class="error" role="alert" style="color:#c5221f;min-height:1.4em"></p>' +
					'<button type="submit" class="btn" value="ok"></button> ' +
					'<button type="button" class="btn cancel"></button>' +
					'</form>';
				const form = dialog.querySelector('form'),
					error = dialog.querySelector('.error'),
					done = (ok) => {
						dialog.close();
						dialog.remove();
						resolve(ok);
					};
				dialog.querySelector('h3').textContent = t('TITLE');
				dialog.querySelector('.who').textContent = email;
				dialog.querySelector('label span').textContent = t('REMEMBER');
				dialog.querySelector('[type=submit]').textContent = t('VERIFY');
				dialog.querySelector('.cancel').textContent = t('CANCEL');
				dialog.querySelector('.cancel').addEventListener('click', () => done(false));
				dialog.addEventListener('cancel', () => done(false));
				form.addEventListener('submit', async (event) => {
					event.preventDefault();
					error.textContent = '';
					const answer = await request('LinkedTwoFactorVerify', {
						email,
						totp_code: form.code.value.trim(),
						totp_remember: form.remember.checked ? '1' : ''
					});
					if (true === answer.result) {
						done(true);
					} else {
						error.textContent = t('locked' === answer.reason ? 'LOCKED' : 'INVALID');
						form.code.select();
					}
				});
				document.body.append(dialog);
				dialog.showModal();
				form.code.focus();
			}),
		// True when the browser may open the linked account.
		allow = async (email) => {
			const state = (await request('LinkedTwoFactorStatus', { email })).result;
			if ('trusted' === state) {
				return true;
			}
			if ('required' === state) {
				return askCode(email);
			}
			alert(t('not-enrolled' === state ? 'NOT_ENROLLED' : 'UNAVAILABLE').replace('%EMAIL%', email));
			return false;
		};

	// Before the bindings are applied, so the menu uses the wrapped handler.
	addEventListener('rl-view-model.create', (e) => {
		const vm = e.detail;
		if ('SystemDropDown' !== vm?.viewModelTemplateID) {
			return;
		}
		const original = vm.accountClick;
		vm.accountClick = (account, event) => {
			if (!account?.email || 0 !== event.button || !account.isAdditional?.()) {
				return original.call(vm, account, event);
			}
			allow(account.email).then((ok) => ok && original.call(vm, account, event));
			return false; // knockout: prevent the default action
		};
	});

	// "Add account": the code of the account being linked goes along with its password.
	addEventListener('rl-view-model', (e) => {
		const vm = e.detail,
			form = vm?.viewModelDom?.querySelector?.('#accountform');
		if (!form || form.querySelector('[name=totp_code]')) {
			return;
		}
		const box = document.createElement('div');
		box.className = 'control-group';
		box.innerHTML =
			'<label></label>' +
			'<input name="totp_code" type="text" class="input-xlarge" inputmode="numeric" maxlength="6" autocomplete="one-time-code">' +
			'<label></label><label><input name="totp_remember" type="checkbox" value="1" checked> <span></span></label>';
		box.querySelector('label').textContent = t('CODE_OF_ACCOUNT');
		box.querySelector('span').textContent = t('REMEMBER');
		form.append(box);
		const sync = () => {
			box.hidden = !!vm.isMain?.();
			box.querySelector('[name=totp_code]').value = '';
		};
		vm.isMain?.subscribe(sync);
		vm.email?.subscribe(sync);
		sync();
	});
})(window.rl);
