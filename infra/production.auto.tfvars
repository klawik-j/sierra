# Settings of the production stack that are not secret. Terraform reads this file on every plan and apply.

# The QA farm (agent verification) connects to the KSeF TEST environment; every other farm uses production KSeF.
ksef_test_orgs = "eb062ce2-d0e2-458e-964e-ded3e27e4014"
