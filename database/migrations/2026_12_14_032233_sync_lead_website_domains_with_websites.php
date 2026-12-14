<?php

use App\Services\DomainNormalizer;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Repair leads whose website domain (what the Leads list shows) still
     * names the old site, left behind when the lead form changed only the
     * website. The website is what the form shows and edits, so it wins.
     */
    public function up(): void
    {
        $domains = app(DomainNormalizer::class);

        DB::table('leads')
            ->select(['id', 'website', 'website_domain'])
            ->chunkById(1000, function ($leads) use ($domains): void {
                foreach ($leads as $lead) {
                    $domain = $domains->domain($lead->website);

                    if ($lead->website_domain !== $domain) {
                        DB::table('leads')->where('id', $lead->id)->update(['website_domain' => $domain]);
                    }
                }
            });
    }

    /**
     * The replaced domains were wrong, so there is nothing to restore.
     */
    public function down(): void
    {
        //
    }
};
