<?php

use RainLoop\Exceptions\ClientException;
use RainLoop\Model\Account;
use RainLoop\Model\AdditionalAccount;
use RainLoop\Notifications;
use RainLoop\Providers\Storage\Enumerations\StorageType;

/**
 * A linked ("additional") account asks for its own two-step verification code once per browser.
 *
 * Enforcement sits on the IMAP, SMTP and Sieve logins of the linked account, not on UI actions:
 * every path that reaches its mail (add, switch, unread counter, import, read, send) has to log
 * in there. The check runs after the password was accepted, so it cannot be used to test codes
 * of an account whose password is unknown.
 */
class LinkedAccount2faPlugin extends \RainLoop\Plugins\AbstractPlugin
{
	const
		NAME     = 'Linked Account 2FA',
		VERSION  = '1.0.0',
		RELEASE  = '2026-12-10',
		REQUIRED = '2.36.0',
		CATEGORY = 'Login',
		LICENSE  = 'MIT',
		DESCRIPTION = 'Linked accounts require their own TOTP code, remembered per browser';

	const MARKER = 'linked-2fa';

	public function Init(): void
	{
		$this->UseLangs(true);
	}
}
