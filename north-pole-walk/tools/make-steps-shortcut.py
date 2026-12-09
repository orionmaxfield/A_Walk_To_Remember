#!/usr/bin/env python3
"""Builds the "Stroll Steps" iPhone Shortcut (unsigned). Sign it on a Mac with:

    python3 tools/make-steps-shortcut.py /tmp/stroll-steps-unsigned.shortcut
    shortcuts sign --mode anyone --input /tmp/stroll-steps-unsigned.shortcut --output public/stroll-steps.shortcut

What the Shortcut does on the phone:
  1. Text: the walker's step key (asked for when the Shortcut is added; never in this file).
  2. Text: the Stroll address (asked for when added; default below).
  3. Find Health Samples: Steps, start date in the last 8 days, grouped by day.
     (8, not 7: the oldest day in the window is a partial day, and the server only
     keeps today and the six days before it, so every day it keeps is a full total.)
  4. Repeat with each sample: one line "yyyy-MM-dd <steps>".
  5. Combine the lines and POST { key, data } as JSON to <address>/api/steps.
"""
import plistlib, sys, uuid

DEFAULT_SITE = 'https://north-pole-walk.pages.dev'
OBJ = '￼'  # the placeholder a variable sits on inside a text field

def U(): return str(uuid.uuid4()).upper()
KEY_ID, SITE_ID, FIND_ID, LINE_ID, END_ID, JOIN_ID, GROUP = U(), U(), U(), U(), U(), U(), U()

def out(uid, name, aggr=None):
    v = {'Type': 'ActionOutput', 'OutputUUID': uid, 'OutputName': name}
    if aggr: v['Aggrandizements'] = aggr
    return v

def text(parts):
    """parts: strings and variable dicts -> a WFTextTokenString."""
    s, att = '', {}
    for p in parts:
        if isinstance(p, str): s += p
        else:
            att['{%d, 1}' % len(s)] = p
            s += OBJ
    return {'Value': {'string': s, 'attachmentsByRange': att}, 'WFSerializationType': 'WFTextTokenString'}

def attachment(v): return {'Value': v, 'WFSerializationType': 'WFTextTokenAttachment'}

def item(prop, fmt=None):
    aggr = [{'Type': 'WFPropertyVariableAggrandizement', 'PropertyName': prop}]
    if fmt: aggr.append({'Type': 'WFDateFormatVariableAggrandizement', 'WFDateFormatStyle': 'Custom', 'WFDateFormat': fmt})
    return {'Type': 'Variable', 'VariableName': 'Repeat Item', 'Aggrandizements': aggr}

def field(key, value):
    return {'WFItemType': 0, 'WFKey': text([key]), 'WFValue': value}

actions = [
    {'WFWorkflowActionIdentifier': 'is.workflow.actions.gettext',
     'WFWorkflowActionParameters': {'UUID': KEY_ID, 'CustomOutputName': 'Step key', 'WFTextActionText': ''}},
    {'WFWorkflowActionIdentifier': 'is.workflow.actions.gettext',
     'WFWorkflowActionParameters': {'UUID': SITE_ID, 'CustomOutputName': 'Stroll address', 'WFTextActionText': DEFAULT_SITE}},
    {'WFWorkflowActionIdentifier': 'is.workflow.actions.filter.health.quantity',
     'WFWorkflowActionParameters': {
        'UUID': FIND_ID,
        'WFContentItemFilter': {'WFSerializationType': 'WFContentPredicateTableTemplate', 'Value': {
            'WFActionParameterFilterPrefix': 1,
            'WFContentPredicateBoundedDate': False,
            'WFActionParameterFilterTemplates': [
                {'Property': 'Type', 'Operator': 4, 'Removable': False, 'VariableOverrides': {},
                 'Enumeration': {'Value': 'Steps', 'WFSerializationType': 'WFStringSubstitutableState'}},
                {'Property': 'Start Date', 'Operator': 1002, 'Removable': False, 'VariableOverrides': {},
                 'Values': {'Number': 8, 'Unit': 16}},
            ]}},
        'WFHKSampleFilteringGroupBy': 'Day',
        'WFContentItemSortProperty': 'Start Date',
        'WFContentItemSortOrder': 'Latest First'}},
    {'WFWorkflowActionIdentifier': 'is.workflow.actions.repeat.each',
     'WFWorkflowActionParameters': {'GroupingIdentifier': GROUP, 'WFControlFlowMode': 0,
                                    'WFInput': attachment(out(FIND_ID, 'Health Samples'))}},
    {'WFWorkflowActionIdentifier': 'is.workflow.actions.gettext',
     'WFWorkflowActionParameters': {'UUID': LINE_ID, 'WFTextActionText': text([item('Start Date', 'yyyy-MM-dd'), ' ', item('Value')])}},
    {'WFWorkflowActionIdentifier': 'is.workflow.actions.repeat.each',
     'WFWorkflowActionParameters': {'GroupingIdentifier': GROUP, 'WFControlFlowMode': 2, 'UUID': END_ID}},
    {'WFWorkflowActionIdentifier': 'is.workflow.actions.text.combine',
     'WFWorkflowActionParameters': {'UUID': JOIN_ID, 'WFTextSeparator': 'New Lines', 'text': attachment(out(END_ID, 'Repeat Results'))}},
    {'WFWorkflowActionIdentifier': 'is.workflow.actions.downloadurl',
     'WFWorkflowActionParameters': {
        'UUID': U(),
        'WFURL': text([out(SITE_ID, 'Stroll address'), '/api/steps']),
        'WFHTTPMethod': 'POST',
        'WFHTTPBodyType': 'JSON',
        'ShowHeaders': False,
        'WFJSONValues': {'WFSerializationType': 'WFDictionaryFieldValue', 'Value': {'WFDictionaryFieldValueItems': [
            field('key', text([out(KEY_ID, 'Step key')])),
            field('data', text([out(JOIN_ID, 'Combined Text')])),
        ]}}}},
]

workflow = {
    'WFWorkflowName': 'Stroll Steps',
    'WFWorkflowMinimumClientVersion': 900,
    'WFWorkflowMinimumClientVersionString': '900',
    'WFWorkflowClientVersion': '2607.0.2',
    'WFWorkflowIcon': {'WFWorkflowIconStartColor': 4282601983, 'WFWorkflowIconGlyphNumber': 59771},
    'WFWorkflowTypes': [],
    'WFWorkflowInputContentItemClasses': [],
    'WFWorkflowOutputContentItemClasses': [],
    'WFWorkflowHasOutputFallback': False,
    'WFWorkflowHasShortcutInputVariables': False,
    'WFQuickActionSurfaces': [],
    'WFWorkflowImportQuestions': [
        {'ActionIndex': 0, 'Category': 'Parameter', 'ParameterKey': 'WFTextActionText', 'DefaultValue': '',
         'Text': 'Paste your step key from the walk app (Team tab, Steps).'},
        {'ActionIndex': 1, 'Category': 'Parameter', 'ParameterKey': 'WFTextActionText', 'DefaultValue': DEFAULT_SITE,
         'Text': 'Stroll address. Leave it as it is unless you were told otherwise.'},
    ],
    'WFWorkflowActions': actions,
}

dest = sys.argv[1] if len(sys.argv) > 1 else 'stroll-steps-unsigned.shortcut'
with open(dest, 'wb') as f:
    plistlib.dump(workflow, f, fmt=plistlib.FMT_BINARY)
print('wrote', dest)
